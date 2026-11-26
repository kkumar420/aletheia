from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
from rest_framework.test import APIRequestFactory

from books.models import Author, Book, Publisher, Tag, Userbook
from books.serializers import (
    AuthorSerializer,
    BookCreateSerializer,
    BookSerializer,
    PublisherSerializer,
    RegisterSerializer,
    TagSerializer,
    UserBookDashboardSerializer,
    UserbookSerializer,
)


pytestmark = pytest.mark.django_db


class TestCatalogueSerializers:
    def test_author_serializer_returns_author_fields(self, author):
        data = AuthorSerializer(author).data

        assert data["id"] == author.pk
        assert data["name"] == "Ursula K. Le Guin"

    def test_publisher_serializer_returns_publisher_fields(self, publisher):
        data = PublisherSerializer(publisher).data

        assert data["id"] == publisher.pk
        assert data["name"] == "Penguin Books"

    def test_book_serializer_nests_authors_and_publisher(self, book, author, publisher):
        data = BookSerializer(book).data

        assert data["title"] == "The Left Hand of Darkness"
        assert data["authors"] == [
            {"id": author.pk, "name": "Ursula K. Le Guin"}
        ]
        assert data["publisher"] == {
            "id": publisher.pk,
            "name": "Penguin Books",
        }

    def test_book_create_serializer_accepts_author_and_publisher_ids(
        self, author, publisher
    ):
        serializer = BookCreateSerializer(
            data={
                "title": "A Wizard of Earthsea",
                "authors": [author.pk],
                "publisher": publisher.pk,
                "isbn": "9780547773742",
            }
        )

        assert serializer.is_valid(), serializer.errors
        created_book = serializer.save()

        assert created_book.title == "A Wizard of Earthsea"
        assert list(created_book.authors.all()) == [author]
        assert created_book.publisher == publisher


class TestTagSerializer:
    def test_tag_serializer_exposes_only_id_and_name(self, user):
        tag = Tag.objects.create(user=user, name="philosophy")

        assert set(TagSerializer(tag).data.keys()) == {"id", "name"}

    def test_tag_serializer_can_save_owner_supplied_by_view(self, user):
        serializer = TagSerializer(data={"name": "history"})

        assert serializer.is_valid(), serializer.errors
        tag = serializer.save(user=user)

        assert tag.user == user
        assert tag.name == "history"


class TestUserbookSerializerRepresentation:
    def test_book_title_uses_global_title_by_default(self, userbook):
        data = UserbookSerializer(userbook).data

        assert data["book_title"] == "The Left Hand of Darkness"

    def test_custom_title_overrides_global_title(self, userbook):
        userbook.custom_title = "My preferred title"
        userbook.save(update_fields=["custom_title"])

        data = UserbookSerializer(userbook).data

        assert data["book_title"] == "My preferred title"

    def test_author_uses_first_book_author_by_default(self, userbook):
        data = UserbookSerializer(userbook).data

        assert data["author"] == "Ursula K. Le Guin"

    def test_custom_author_overrides_global_authors(self, userbook):
        userbook.custom_author = "A different author credit"
        userbook.save(update_fields=["custom_author"])

        data = UserbookSerializer(userbook).data

        assert data["author"] == "A different author credit"

    def test_missing_author_is_represented_as_empty_string(self, user):
        book_without_author = Book.objects.create(title="Anonymous work")
        entry = Userbook.objects.create(user=user, book=book_without_author)

        assert UserbookSerializer(entry).data["author"] == ""

    def test_custom_cover_is_preferred_over_global_cover(self):
        custom_image = SimpleNamespace(
            url="https://res.cloudinary.com/demo/custom-cover.jpg"
        )
        global_image = SimpleNamespace(
            url="https://res.cloudinary.com/demo/global-cover.jpg"
        )
        obj = SimpleNamespace(
            custom_cover=custom_image,
            book=SimpleNamespace(cover_image=global_image),
        )

        assert UserbookSerializer().get_cover_image(obj) == custom_image.url

    def test_global_cover_is_used_when_custom_cover_is_missing(self):
        global_image = SimpleNamespace(url="https://example.com/book-cover.jpg")
        obj = SimpleNamespace(
            custom_cover=None,
            book=SimpleNamespace(cover_image=global_image),
        )

        assert UserbookSerializer().get_cover_image(obj) == global_image.url

    def test_local_cover_is_made_absolute_when_request_is_available(self):
        local_image = SimpleNamespace(url="/media/covers/book.jpg")
        obj = SimpleNamespace(
            custom_cover=None,
            book=SimpleNamespace(cover_image=local_image),
        )
        request = APIRequestFactory().get("/")
        serializer = UserbookSerializer(context={"request": request})

        assert serializer.get_cover_image(obj) == (
            "http://testserver/media/covers/book.jpg"
        )

    def test_local_cover_remains_relative_without_request(self):
        local_image = SimpleNamespace(url="/media/covers/book.jpg")
        obj = SimpleNamespace(
            custom_cover=None,
            book=SimpleNamespace(cover_image=local_image),
        )

        assert UserbookSerializer().get_cover_image(obj) == (
            "/media/covers/book.jpg"
        )

    def test_missing_cover_is_represented_as_empty_string(self, userbook):
        assert UserbookSerializer(userbook).data["cover_image"] == ""

    def test_tags_are_returned_as_nested_read_only_objects(self, userbook, user):
        tag = Tag.objects.create(user=user, name="philosophy")
        userbook.tags.add(tag)

        data = UserbookSerializer(userbook).data

        assert data["tags"] == [{"id": tag.pk, "name": "philosophy"}]
        assert "tag_names" not in data


class TestUserbookSerializerValidationAndTags:
    def test_tag_names_are_trimmed_lowercased_and_deduplicated(self, book):
        serializer = UserbookSerializer(
            data={
                "book": book.pk,
                "tag_names": [" Fiction ", "fiction", "HISTORY", "  "],
            }
        )

        assert serializer.is_valid(), serializer.errors
        assert serializer.validated_data["tag_names"] == ["fiction", "history"]

    def test_create_assigns_normalised_tags_to_userbook_owner(self, user, book):
        serializer = UserbookSerializer(
            data={"book": book.pk, "tag_names": [" Philosophy ", "PHILOSOPHY"]}
        )

        assert serializer.is_valid(), serializer.errors
        entry = serializer.save(user=user)

        assert list(entry.tags.values_list("name", flat=True)) == ["philosophy"]
        assert all(tag.user_id == user.pk for tag in entry.tags.all())

    def test_create_without_tag_names_creates_entry_without_tags(self, user, book):
        serializer = UserbookSerializer(data={"book": book.pk})

        assert serializer.is_valid(), serializer.errors
        entry = serializer.save(user=user)

        assert entry.tags.count() == 0

    def test_update_replaces_existing_tags(self, userbook, user):
        old_tag = Tag.objects.create(user=user, name="old-tag")
        userbook.tags.add(old_tag)
        serializer = UserbookSerializer(
            userbook,
            data={"tag_names": ["new-tag"]},
            partial=True,
        )

        assert serializer.is_valid(), serializer.errors
        updated_entry = serializer.save()

        assert list(updated_entry.tags.values_list("name", flat=True)) == ["new-tag"]

    def test_omitting_tag_names_preserves_existing_tags(self, userbook, user):
        tag = Tag.objects.create(user=user, name="keep-me")
        userbook.tags.add(tag)
        serializer = UserbookSerializer(
            userbook,
            data={"notes": "Updated notes"},
            partial=True,
        )

        assert serializer.is_valid(), serializer.errors
        updated_entry = serializer.save()

        assert list(updated_entry.tags.all()) == [tag]

    def test_empty_tag_names_clears_existing_tags(self, userbook, user):
        tag = Tag.objects.create(user=user, name="remove-me")
        userbook.tags.add(tag)
        serializer = UserbookSerializer(
            userbook,
            data={"tag_names": []},
            partial=True,
        )

        assert serializer.is_valid(), serializer.errors
        updated_entry = serializer.save()

        assert updated_entry.tags.count() == 0

    def test_tag_names_never_assign_another_users_tag(self, userbook, other_user):
        foreign_tag = Tag.objects.create(user=other_user, name="shared-name")
        serializer = UserbookSerializer(
            userbook,
            data={"tag_names": ["shared-name"]},
            partial=True,
        )

        assert serializer.is_valid(), serializer.errors
        updated_entry = serializer.save()

        assigned_tag = updated_entry.tags.get()
        assert assigned_tag.name == foreign_tag.name
        assert assigned_tag.user_id == userbook.user_id
        assert assigned_tag.pk != foreign_tag.pk

    def test_invalid_rating_is_rejected(self, book):
        for rating in ("-0.1", "5.1"):
            serializer = UserbookSerializer(
                data={"book": book.pk, "rating": rating}
            )
            assert not serializer.is_valid()
            assert "rating" in serializer.errors

    @pytest.mark.parametrize("rating", ["0.0", "2.5", "5.0"])
    def test_valid_rating_is_accepted(self, book, rating):
        serializer = UserbookSerializer(
            data={"book": book.pk, "rating": rating}
        )

        assert serializer.is_valid(), serializer.errors
        assert serializer.validated_data["rating"] == Decimal(rating)

    def test_invalid_date_order_is_rejected_on_create(self, book):
        serializer = UserbookSerializer(
            data={
                "book": book.pk,
                "start_date": "2026-05-10",
                "finish_date": "2026-05-09",
            }
        )

        assert not serializer.is_valid()
        assert "finish_date" in serializer.errors

    def test_invalid_date_order_is_rejected_on_partial_update(self, userbook):
        userbook.start_date = date(2026, 5, 10)
        userbook.save(update_fields=["start_date"])
        serializer = UserbookSerializer(
            userbook,
            data={"finish_date": "2026-05-09"},
            partial=True,
        )

        assert not serializer.is_valid()
        assert "finish_date" in serializer.errors

    def test_updating_start_date_checks_existing_finish_date(self, userbook):
        userbook.finish_date = date(2026, 5, 10)
        userbook.save(update_fields=["finish_date"])
        serializer = UserbookSerializer(
            userbook,
            data={"start_date": "2026-05-11"},
            partial=True,
        )

        assert not serializer.is_valid()
        assert "finish_date" in serializer.errors

    def test_equal_start_and_finish_dates_are_accepted(self, book):
        serializer = UserbookSerializer(
            data={
                "book": book.pk,
                "start_date": "2026-05-10",
                "finish_date": "2026-05-10",
            }
        )

        assert serializer.is_valid(), serializer.errors


class TestUserBookDashboardSerializer:
    def test_dashboard_serializer_uses_custom_display_values(self, userbook):
        userbook.custom_title = "Dashboard title"
        userbook.custom_author = "Dashboard author"
        userbook.save(update_fields=["custom_title", "custom_author"])

        data = UserBookDashboardSerializer(userbook).data

        assert data["title"] == "Dashboard title"
        assert data["author"] == "Dashboard author"
        assert "book" not in data
        assert "notes" not in data
        assert "ebook_file" not in data

    def test_dashboard_fields_are_read_only(self, userbook):
        serializer = UserBookDashboardSerializer(
            userbook,
            data={"title": "Attempted change", "status": "READ"},
            partial=True,
        )

        assert serializer.is_valid(), serializer.errors
        assert serializer.validated_data == {}


class TestRegisterSerializer:
    def test_registration_creates_user_with_hashed_password(self):
        password = "Test-password-123!"
        serializer = RegisterSerializer(
            data={"username": "new_reader", "password": password}
        )

        assert serializer.is_valid(), serializer.errors
        created_user = serializer.save()

        assert created_user.username == "new_reader"
        assert created_user.check_password(password)
        assert created_user.password != password
        assert created_user.email == ""

    def test_registration_preserves_password_whitespace(self):
        password = " Test-password-123! "
        serializer = RegisterSerializer(
            data={"username": "spaced_password_user", "password": password}
        )

        assert serializer.is_valid(), serializer.errors
        created_user = serializer.save()

        assert created_user.check_password(password)
        assert not created_user.check_password(password.strip())

    def test_registration_accepts_optional_blank_email(self):
        serializer = RegisterSerializer(
            data={
                "username": "blank_email_user",
                "email": "",
                "password": "Test-password-123!",
            }
        )

        assert serializer.is_valid(), serializer.errors
        created_user = serializer.save()

        assert created_user.email == ""

    def test_registration_rejects_invalid_email(self):
        serializer = RegisterSerializer(
            data={
                "username": "invalid_email_user",
                "email": "not-an-email",
                "password": "Test-password-123!",
            }
        )

        assert not serializer.is_valid()
        assert "email" in serializer.errors

    def test_registration_rejects_duplicate_username(self, user):
        serializer = RegisterSerializer(
            data={
                "username": user.username,
                "password": "Test-password-123!",
            }
        )

        assert not serializer.is_valid()
        assert "username" in serializer.errors

    def test_registration_rejects_too_short_password(self):
        serializer = RegisterSerializer(
            data={"username": "short_password_user", "password": "123"}
        )

        assert not serializer.is_valid()
        assert "password" in serializer.errors