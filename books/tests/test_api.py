"""Integration tests for Aletheia's book, tag and external-service APIs."""

from io import BytesIO

import pytest
import requests
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from PIL import Image
from rest_framework.test import APIClient

from books.models import Author, Book, Publisher, Tag, Userbook


pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client():
    """Return an unauthenticated DRF test client."""
    return APIClient()


@pytest.fixture
def authenticated_client(user):
    """Return a client authenticated as the primary test user."""
    client = APIClient()
    # JWT issuance is tested in test_auth.py. Here we focus on endpoint
    # behaviour and use DRF's built-in test authentication.
    client.force_authenticate(user=user)
    return client


@pytest.fixture(autouse=True)
def prevent_external_cover_downloads(monkeypatch):
    """Keep add-book API tests independent of OpenLibrary/Cloudinary."""
    monkeypatch.setattr("books.views._save_book_cover", lambda *args, **kwargs: None)


def response_items(response):
    """Return list items from paginated or unpaginated DRF responses."""
    payload = response.data
    if isinstance(payload, dict) and "results" in payload:
        return payload["results"]
    return payload


def make_test_image(name="cover.png"):
    """Create a small valid PNG upload without relying on external files."""
    image = Image.new("RGB", (8, 8), color="navy")
    content = BytesIO()
    image.save(content, format="PNG")
    return SimpleUploadedFile(name, content.getvalue(), content_type="image/png")


class TestUserbookAPI:
    def test_create_userbook_assigns_the_authenticated_user(
        self, authenticated_client, user, book
    ):
        response = authenticated_client.post(
            reverse("userbooks-list"),
            {"book": book.pk, "status": "READING", "notes": "Started today"},
            format="json",
        )

        assert response.status_code == 201, response.data
        entry = Userbook.objects.get(pk=response.data["id"])
        assert entry.user == user
        assert entry.book == book
        assert entry.status == "READING"
        assert entry.notes == "Started today"

    def test_create_userbook_creates_normalised_user_owned_tags(
        self, authenticated_client, user, book
    ):
        response = authenticated_client.post(
            reverse("userbooks-list"),
            {
                "book": book.pk,
                "tag_names": [" Philosophy ", "FICTION", "philosophy", ""],
            },
            format="json",
        )

        assert response.status_code == 201, response.data
        entry = Userbook.objects.get(pk=response.data["id"])
        assert set(entry.tags.values_list("name", flat=True)) == {
            "philosophy",
            "fiction",
        }
        assert entry.tags.filter(user=user).count() == 2

    def test_list_returns_dashboard_representation(
        self, authenticated_client, userbook
    ):
        response = authenticated_client.get(reverse("userbooks-list"))

        assert response.status_code == 200
        items = response_items(response)
        assert len(items) == 1
        assert items[0]["title"] == userbook.book.title
        assert items[0]["status"] == userbook.status
        assert "book_title" not in items[0]

    def test_status_query_parameter_filters_library_entries(
        self, authenticated_client, user, book, userbook
    ):
        Userbook.objects.create(user=user, book=Book.objects.create(title="Another Book"), status="READ")

        response = authenticated_client.get(
            reverse("userbooks-list"),
            {"status": "READ"},
        )

        assert response.status_code == 200
        items = response_items(response)
        assert len(items) == 1
        assert items[0]["status"] == "READ"
        assert items[0]["title"] == "Another Book"

    def test_list_does_not_include_another_users_entries(
        self, authenticated_client, userbook, other_user
    ):
        Userbook.objects.create(user=other_user, book=userbook.book)

        response = authenticated_client.get(reverse("userbooks-list"))

        assert response.status_code == 200
        ids = {str(item["id"]) for item in response_items(response)}
        assert ids == {str(userbook.pk)}

    def test_partial_update_changes_only_supplied_fields(
        self, authenticated_client, userbook
    ):
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})
        response = authenticated_client.patch(
            url,
            {"status": "READ", "notes": "Finished"},
            format="json",
        )

        assert response.status_code == 200, response.data
        userbook.refresh_from_db()
        assert userbook.status == "READ"
        assert userbook.notes == "Finished"
        assert userbook.rating is None

    def test_partial_update_with_tag_names_replaces_existing_tags(
        self, authenticated_client, userbook, user
    ):
        old_tag = Tag.objects.create(user=user, name="old-tag")
        userbook.tags.add(old_tag)
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})

        response = authenticated_client.patch(
            url,
            {"tag_names": [" New Tag ", "NEW TAG", "second-tag"]},
            format="json",
        )

        assert response.status_code == 200, response.data
        assert set(userbook.tags.values_list("name", flat=True)) == {
            "new tag",
            "second-tag",
        }

    def test_omitting_tag_names_preserves_existing_tags(
        self, authenticated_client, userbook, user
    ):
        tag = Tag.objects.create(user=user, name="keep-me")
        userbook.tags.add(tag)
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})

        response = authenticated_client.patch(
            url,
            {"notes": "Updated note"},
            format="json",
        )

        assert response.status_code == 200, response.data
        assert list(userbook.tags.values_list("name", flat=True)) == ["keep-me"]

    def test_empty_tag_names_clears_existing_tags(
        self, authenticated_client, userbook, user
    ):
        tag = Tag.objects.create(user=user, name="remove-me")
        userbook.tags.add(tag)
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})

        response = authenticated_client.patch(
            url,
            {"tag_names": []},
            format="json",
        )

        assert response.status_code == 200, response.data
        assert not userbook.tags.exists()

    def test_partial_update_rejects_rating_above_five(
        self, authenticated_client, userbook
    ):
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})
        response = authenticated_client.patch(
            url,
            {"rating": "5.1"},
            format="json",
        )

        assert response.status_code == 400
        assert "rating" in response.data

    def test_partial_update_rejects_finish_date_before_start_date(
        self, authenticated_client, userbook
    ):
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})
        response = authenticated_client.patch(
            url,
            {"start_date": "2026-05-10", "finish_date": "2026-05-09"},
            format="json",
        )

        assert response.status_code == 400
        assert "finish_date" in response.data

    def test_user_cannot_retrieve_another_users_userbook(
        self, authenticated_client, other_user, userbook
    ):
        other_entry = Userbook.objects.create(user=other_user, book=userbook.book)
        url = reverse("userbooks-detail", kwargs={"pk": other_entry.pk})

        response = authenticated_client.get(url)

        assert response.status_code == 404

    def test_user_cannot_update_another_users_userbook(
        self, authenticated_client, other_user, userbook
    ):
        other_entry = Userbook.objects.create(user=other_user, book=userbook.book)
        url = reverse("userbooks-detail", kwargs={"pk": other_entry.pk})

        response = authenticated_client.patch(
            url,
            {"notes": "Attempted access"},
            format="json",
        )

        assert response.status_code == 404
        other_entry.refresh_from_db()
        assert other_entry.notes == ""

    def test_user_cannot_delete_another_users_userbook(
        self, authenticated_client, other_user, userbook
    ):
        other_entry = Userbook.objects.create(user=other_user, book=userbook.book)
        url = reverse("userbooks-detail", kwargs={"pk": other_entry.pk})

        response = authenticated_client.delete(url)

        assert response.status_code == 404
        assert Userbook.objects.filter(pk=other_entry.pk).exists()

    def test_user_can_delete_their_own_userbook(
        self, authenticated_client, userbook
    ):
        url = reverse("userbooks-detail", kwargs={"pk": userbook.pk})

        response = authenticated_client.delete(url)

        assert response.status_code == 204
        assert not Userbook.objects.filter(pk=userbook.pk).exists()


class TestTagAPI:
    def test_create_tag_assigns_authenticated_user(
        self, authenticated_client, user
    ):
        response = authenticated_client.post(
            reverse("tags-list"),
            {"name": "philosophy"},
            format="json",
        )

        assert response.status_code == 201, response.data
        tag = Tag.objects.get(pk=response.data["id"])
        assert tag.user == user

    def test_list_returns_only_authenticated_users_tags(
        self, authenticated_client, user, other_user
    ):
        Tag.objects.create(user=user, name="my-tag")
        Tag.objects.create(user=other_user, name="other-tag")

        response = authenticated_client.get(reverse("tags-list"))

        assert response.status_code == 200
        assert {item["name"] for item in response_items(response)} == {"my-tag"}

    def test_user_cannot_retrieve_another_users_tag(
        self, authenticated_client, other_user
    ):
        other_tag = Tag.objects.create(user=other_user, name="private-tag")

        response = authenticated_client.get(
            reverse("tags-detail", kwargs={"pk": other_tag.pk})
        )

        assert response.status_code == 404

    def test_user_cannot_delete_another_users_tag(
        self, authenticated_client, other_user
    ):
        other_tag = Tag.objects.create(user=other_user, name="private-tag")

        response = authenticated_client.delete(
            reverse("tags-detail", kwargs={"pk": other_tag.pk})
        )

        assert response.status_code == 404
        assert Tag.objects.filter(pk=other_tag.pk).exists()

    def test_user_can_delete_their_own_tag(
        self, authenticated_client, user
    ):
        tag = Tag.objects.create(user=user, name="delete-me")

        response = authenticated_client.delete(
            reverse("tags-detail", kwargs={"pk": tag.pk})
        )

        assert response.status_code == 204
        assert not Tag.objects.filter(pk=tag.pk).exists()


class TestAddBookAPI:
    def test_add_book_creates_global_book_and_userbook(
        self, authenticated_client, user
    ):
        response = authenticated_client.post(
            reverse("add_book"),
            {
                "title": "A Wizard of Earthsea",
                "author": "Ursula K. Le Guin",
                "publisher": "Ace Books",
                "isbn": "9780441007317",
            },
            format="json",
        )

        assert response.status_code == 201, response.data
        book = Book.objects.get(pk=response.data["book_id"])
        entry = Userbook.objects.get(pk=response.data["userbook_id"])
        assert book.title == "A Wizard of Earthsea"
        assert book.publisher.name == "Ace Books"
        assert list(book.authors.values_list("name", flat=True)) == ["Ursula K. Le Guin"]
        assert entry.user == user
        assert entry.book == book
        assert entry.status == "WANT"

    def test_add_book_reuses_existing_global_book_by_isbn(
        self, authenticated_client, user, book
    ):
        response = authenticated_client.post(
            reverse("add_book"),
            {
                "title": "Different OpenLibrary Title",
                "author": "Ursula K. Le Guin",
                "isbn": book.isbn,
            },
            format="json",
        )

        assert response.status_code == 201, response.data
        assert Book.objects.count() == 1
        entry = Userbook.objects.get(pk=response.data["userbook_id"])
        assert entry.book == book

    def test_another_user_can_add_the_same_global_book(
        self, other_user, userbook
    ):
        book = userbook.book

        other_client = APIClient()
        other_client.force_authenticate(user=other_user)

        response = other_client.post(
            reverse("add_book"),
            {
                "title": book.title,
                "author": "Ursula K. Le Guin",
                "isbn": book.isbn,
            },
            format="json",
        )

        assert response.status_code == 201, response.data
        assert Book.objects.count() == 1
        assert Userbook.objects.filter(book=book).count() == 2
        assert Userbook.objects.filter(user=other_user, book=book).exists()

    def test_add_book_rejects_blank_title(self, authenticated_client):
        response = authenticated_client.post(
            reverse("add_book"),
            {"title": "   "},
            format="json",
        )

        assert response.status_code == 400
        assert not Book.objects.exists()

    def test_add_book_rejects_non_text_title(self, authenticated_client):
        response = authenticated_client.post(
            reverse("add_book"),
            {"title": ["not", "text"]},
            format="json",
        )

        assert response.status_code == 400
        assert not Book.objects.exists()

    def test_add_book_rejects_duplicate_library_entry(
        self, authenticated_client, book, user
    ):
        Userbook.objects.create(user=user, book=book)

        response = authenticated_client.post(
            reverse("add_book"),
            {
                "title": book.title,
                "author": "Ursula K. Le Guin",
                "isbn": book.isbn,
            },
            format="json",
        )

        assert response.status_code == 400
        assert Userbook.objects.filter(user=user, book=book).count() == 1


class TestManualAddBookAPI:
    def test_manual_add_creates_book_and_personal_library_entry(
        self, authenticated_client, user
    ):
        response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "The Dispossessed", "author": "Ursula K. Le Guin"},
            format="multipart",
        )

        assert response.status_code == 201, response.data
        entry = Userbook.objects.get(pk=response.data["userbook_id"])
        assert entry.user == user
        assert entry.book.title == "The Dispossessed"
        assert entry.custom_title == "The Dispossessed"
        assert entry.custom_author == "Ursula K. Le Guin"
        assert entry.status == "WANT"

    def test_manual_add_without_author_is_supported(
        self, authenticated_client, user
    ):
        response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "A Book Without an Author"},
            format="multipart",
        )

        assert response.status_code == 201, response.data
        entry = Userbook.objects.get(pk=response.data["userbook_id"])
        assert entry.user == user
        assert entry.custom_author == ""

    def test_manual_add_rejects_blank_title(self, authenticated_client):
        response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "   ", "author": "Someone"},
            format="multipart",
        )

        assert response.status_code == 400
        assert not Book.objects.exists()

    def test_manual_add_rejects_invalid_cover_file(self, authenticated_client):
        invalid_file = SimpleUploadedFile(
            "not-an-image.txt",
            b"This is not an image.",
            content_type="text/plain",
        )

        response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "A Book", "cover": invalid_file},
            format="multipart",
        )

        assert response.status_code == 400
        assert not Book.objects.exists()

    def test_manual_add_rejects_duplicate_entry(
        self, authenticated_client, user
    ):
        first_response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "Repeated Manual Book", "author": "A. Writer"},
            format="multipart",
        )
        assert first_response.status_code == 201, first_response.data

        second_response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "Repeated Manual Book", "author": "A. Writer"},
            format="multipart",
        )

        assert second_response.status_code == 400
        assert Userbook.objects.filter(user=user).count() == 1

    def test_manual_add_accepts_a_valid_cover_image(
        self, authenticated_client, user, settings, tmp_path
    ):
        # Isolate this test's upload from the developer's configured media
        # backend and avoid making any real Cloudinary calls.
        settings.STORAGES = {
            "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
            "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
        }
        settings.MEDIA_ROOT = tmp_path

        response = authenticated_client.post(
            reverse("manual_add_book"),
            {"title": "A Book With a Cover", "cover": make_test_image()},
            format="multipart",
        )

        assert response.status_code == 201, response.data
        entry = Userbook.objects.get(pk=response.data["userbook_id"])
        assert entry.custom_cover
        assert entry.custom_cover.name.startswith("covers/custom/")


class TestOpenLibraryAPI:
    def test_search_requires_at_least_one_query_parameter(self, authenticated_client):
        response = authenticated_client.get(reverse("search_openlibrary"))

        assert response.status_code == 400
        assert "error" in response.data

    @pytest.mark.parametrize("page", ["0", "-1", "abc"])
    def test_search_rejects_invalid_page_numbers(
        self, authenticated_client, page
    ):
        response = authenticated_client.get(
            reverse("search_openlibrary"),
            {"q": "Dune", "page": page},
        )

        assert response.status_code == 400

    def test_search_returns_normalised_openlibrary_results(
        self, authenticated_client, monkeypatch
    ):
        class FakeResponse:
            def raise_for_status(self):
                pass

            def json(self):
                return {
                    "docs": [
                        {
                            "title": "Dune",
                            "author_name": ["Frank Herbert"],
                            "publisher": ["Chilton Books"],
                            "isbn": ["9780441172719"],
                            "cover_i": 12345,
                            "key": "/works/OL893415W",
                        },
                        {"title": "Incomplete result"},
                        "unexpected non-dictionary result",
                    ]
                }

        captured = {}

        def fake_get(url, **kwargs):
            captured["url"] = url
            captured.update(kwargs)
            return FakeResponse()

        monkeypatch.setattr("books.views.requests.get", fake_get)
        response = authenticated_client.get(
            reverse("search_openlibrary"),
            {"q": "Dune", "page": "2"},
        )

        assert response.status_code == 200
        assert response.data == [
            {
                "title": "Dune",
                "author_name": "Frank Herbert",
                "publisher": "Chilton Books",
                "isbn": "9780441172719",
                "cover_i": 12345,
                "key": "/works/OL893415W",
                "local_cover": None,
            },
            {
                "title": "Incomplete result",
                "author_name": None,
                "publisher": None,
                "isbn": None,
                "cover_i": None,
                "key": None,
                "local_cover": None,
            },
        ]
        assert captured["params"]["page"] == 2
        assert captured["params"]["limit"] == 5

    def test_search_returns_bad_gateway_when_openlibrary_is_unavailable(
        self, authenticated_client, monkeypatch
    ):
        def failing_get(*args, **kwargs):
            raise requests.Timeout("OpenLibrary timed out")

        monkeypatch.setattr("books.views.requests.get", failing_get)
        response = authenticated_client.get(
            reverse("search_openlibrary"),
            {"q": "Dune"},
        )

        assert response.status_code == 502
        assert "error" in response.data

    def test_search_returns_bad_gateway_for_invalid_json(
        self, authenticated_client, monkeypatch
    ):
        class InvalidJSONResponse:
            def raise_for_status(self):
                pass

            def json(self):
                raise ValueError("Invalid JSON")

        monkeypatch.setattr(
            "books.views.requests.get",
            lambda *args, **kwargs: InvalidJSONResponse(),
        )
        response = authenticated_client.get(
            reverse("search_openlibrary"),
            {"q": "Dune"},
        )

        assert response.status_code == 502


class TestProxyCoverAPI:
    def test_proxy_cover_rejects_missing_or_invalid_identifiers(
        self, authenticated_client
    ):
        response = authenticated_client.get(reverse("proxy_cover"))
        assert response.status_code == 400

        response = authenticated_client.get(
            reverse("proxy_cover"),
            {"cover_i": "https://attacker.example/image.jpg"},
        )
        assert response.status_code == 400

    def test_proxy_cover_returns_image_and_security_headers(
        self, authenticated_client, monkeypatch
    ):
        image_bytes = b"x" * 1200
        monkeypatch.setattr(
            "books.views._download_image",
            lambda *args, **kwargs: (image_bytes, "jpg", "image/jpeg"),
        )

        response = authenticated_client.get(
            reverse("proxy_cover"),
            {"cover_i": "12345"},
        )

        assert response.status_code == 200
        assert response["Content-Type"] == "image/jpeg"
        assert response["Cache-Control"] == "private, max-age=86400"
        assert response["X-Content-Type-Options"] == "nosniff"
        assert response.content == image_bytes

    def test_proxy_cover_returns_not_found_when_download_fails(
        self, authenticated_client, monkeypatch
    ):
        monkeypatch.setattr(
            "books.views._download_image",
            lambda *args, **kwargs: None,
        )

        response = authenticated_client.get(
            reverse("proxy_cover"),
            {"cover_i": "12345"},
        )

        assert response.status_code == 404


class TestBulkDeleteAPI:
    def test_bulk_delete_removes_only_the_authenticated_users_entries(
        self, authenticated_client, user, other_user, userbook
    ):
        other_entry = Userbook.objects.create(user=other_user, book=userbook.book)
        response = authenticated_client.post(
            reverse("bulk_delete_userbooks"),
            {"ids": [str(userbook.pk), str(other_entry.pk)]},
            format="json",
        )

        assert response.status_code == 200
        assert response.data == {"deleted": 1}
        assert not Userbook.objects.filter(pk=userbook.pk).exists()
        assert Userbook.objects.filter(pk=other_entry.pk).exists()

    @pytest.mark.parametrize("payload", [{}, {"ids": []}, {"ids": "not-a-list"}])
    def test_bulk_delete_rejects_missing_or_empty_id_lists(
        self, authenticated_client, payload
    ):
        response = authenticated_client.post(
            reverse("bulk_delete_userbooks"),
            payload,
            format="json",
        )

        assert response.status_code == 400

    def test_bulk_delete_rejects_invalid_uuid(self, authenticated_client):
        response = authenticated_client.post(
            reverse("bulk_delete_userbooks"),
            {"ids": ["not-a-uuid"]},
            format="json",
        )

        assert response.status_code == 400

    def test_bulk_delete_rejects_more_than_one_hundred_ids(
        self, authenticated_client
    ):
        response = authenticated_client.post(
            reverse("bulk_delete_userbooks"),
            {"ids": [f"00000000-0000-0000-0000-{value:012d}" for value in range(101)]},
            format="json",
        )

        assert response.status_code == 400

    def test_bulk_delete_returns_zero_when_no_ids_belong_to_user(
        self, authenticated_client, other_user, userbook
    ):
        other_entry = Userbook.objects.create(user=other_user, book=userbook.book)
        response = authenticated_client.post(
            reverse("bulk_delete_userbooks"),
            {"ids": [str(other_entry.pk)]},
            format="json",
        )

        assert response.status_code == 200
        assert response.data == {"deleted": 0}
        assert Userbook.objects.filter(pk=other_entry.pk).exists()