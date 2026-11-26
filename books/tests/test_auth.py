"""Authentication and access-control tests for the Aletheia API."""

import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APIClient

from books.models import Tag, Userbook


User = get_user_model()
pytestmark = pytest.mark.django_db


@pytest.fixture
def api_client():
    """Return an unauthenticated DRF test client."""
    return APIClient()


def obtain_access_token(client, username, password):
    """Authenticate with the real SimpleJWT token endpoint."""
    response = client.post(
        reverse("token_obtain_pair"),
        {"username": username, "password": password},
        format="json",
    )
    assert response.status_code == 200, response.data
    return response.data["access"]


def response_items(response):
    """Handle both paginated and unpaginated DRF list responses."""
    payload = response.data
    if isinstance(payload, dict) and "results" in payload:
        return payload["results"]
    return payload


class TestRegistrationAPI:
    def test_registration_is_available_without_authentication(self, api_client):
        response = api_client.post(
            reverse("register"),
            {
                "username": "new_reader",
                "email": "new_reader@example.com",
                "password": "A-Strong-Passphrase-824!",
            },
            format="json",
        )

        assert response.status_code == 201
        assert response.data == {"message": "User created successfully"}
        assert User.objects.filter(username="new_reader").exists()

    def test_registration_hashes_the_password(self, api_client):
        password = "A-Strong-Passphrase-824!"
        response = api_client.post(
            reverse("register"),
            {"username": "hashed_reader", "password": password},
            format="json",
        )

        assert response.status_code == 201
        created_user = User.objects.get(username="hashed_reader")
        assert created_user.password != password
        assert created_user.check_password(password)
        assert created_user.email == ""

    def test_registration_preserves_password_whitespace(self, api_client):
        password = "  Unique-Passphrase-824!  "
        response = api_client.post(
            reverse("register"),
            {"username": "space_reader", "password": password},
            format="json",
        )

        assert response.status_code == 201, response.data
        created_user = User.objects.get(username="space_reader")
        assert created_user.check_password(password)
        assert not created_user.check_password(password.strip())

    def test_registration_rejects_a_weak_password(self, api_client):
        response = api_client.post(
            reverse("register"),
            {"username": "weak_reader", "password": "123"},
            format="json",
        )

        assert response.status_code == 400
        assert "password" in response.data
        assert not User.objects.filter(username="weak_reader").exists()

    def test_registration_rejects_a_duplicate_username(self, api_client, user):
        response = api_client.post(
            reverse("register"),
            {
                "username": user.username,
                "email": "another@example.com",
                "password": "A-Strong-Passphrase-824!",
            },
            format="json",
        )

        assert response.status_code == 400
        assert "username" in response.data
        assert User.objects.filter(username=user.username).count() == 1

    def test_registration_rejects_an_invalid_email(self, api_client):
        response = api_client.post(
            reverse("register"),
            {
                "username": "invalid_email_reader",
                "email": "not-an-email",
                "password": "A-Strong-Passphrase-824!",
            },
            format="json",
        )

        assert response.status_code == 400
        assert "email" in response.data
        assert not User.objects.filter(username="invalid_email_reader").exists()


class TestJWTAuthenticationAPI:
    def test_valid_credentials_return_access_and_refresh_tokens(
        self, api_client, user
    ):
        response = api_client.post(
            reverse("token_obtain_pair"),
            {"username": user.username, "password": "Test-password-123!"},
            format="json",
        )

        assert response.status_code == 200
        assert response.data.get("access")
        assert response.data.get("refresh")

    def test_invalid_password_does_not_return_tokens(self, api_client, user):
        response = api_client.post(
            reverse("token_obtain_pair"),
            {"username": user.username, "password": "incorrect-password"},
            format="json",
        )

        assert response.status_code == 401
        assert "access" not in response.data
        assert "refresh" not in response.data

    def test_valid_refresh_token_returns_a_new_access_token(
        self, api_client, user
    ):
        token_response = api_client.post(
            reverse("token_obtain_pair"),
            {"username": user.username, "password": "Test-password-123!"},
            format="json",
        )
        assert token_response.status_code == 200, token_response.data

        response = api_client.post(
            reverse("token_refresh"),
            {"refresh": token_response.data["refresh"]},
            format="json",
        )

        assert response.status_code == 200
        assert response.data.get("access")

    def test_invalid_refresh_token_is_rejected(self, api_client):
        response = api_client.post(
            reverse("token_refresh"),
            {"refresh": "not-a-valid-refresh-token"},
            format="json",
        )

        assert response.status_code == 401
        assert "access" not in response.data


class TestAuthenticationAndAuthorization:
    @pytest.mark.parametrize(
        ("route_name", "method"),
        [
            ("userbooks-list", "get"),
            ("tags-list", "get"),
            ("author-list", "get"),
            ("publisher-list", "get"),
            ("book-list", "get"),
            ("search_openlibrary", "get"),
            ("add_book", "post"),
            ("manual_add_book", "post"),
            ("proxy_cover", "get"),
            ("bulk_delete_userbooks", "post"),
        ],
    )
    def test_protected_endpoints_reject_anonymous_requests(
        self, api_client, route_name, method
    ):
        url = reverse(route_name)
        request_method = getattr(api_client, method)

        if method == "post":
            response = request_method(url, {}, format="json")
        else:
            response = request_method(url)

        assert response.status_code in (401, 403)

    def test_jwt_access_token_authenticates_a_user(
        self, api_client, user
    ):
        access_token = obtain_access_token(
            api_client,
            user.username,
            "Test-password-123!",
        )
        api_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access_token}"
        )

        response = api_client.get(reverse("userbooks-list"))

        assert response.status_code == 200

    def test_user_can_only_see_their_own_library_entries(
        self, api_client, user, other_user, userbook
    ):
        other_entry = Userbook.objects.create(
            user=other_user,
            book=userbook.book,
        )
        access_token = obtain_access_token(
            api_client,
            user.username,
            "Test-password-123!",
        )
        api_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access_token}"
        )

        response = api_client.get(reverse("userbooks-list"))

        assert response.status_code == 200
        returned_ids = {str(item["id"]) for item in response_items(response)}
        assert str(userbook.pk) in returned_ids
        assert str(other_entry.pk) not in returned_ids

    def test_user_can_only_see_their_own_tags(
        self, api_client, user, other_user
    ):
        Tag.objects.create(user=user, name="my-philosophy")
        Tag.objects.create(user=other_user, name="their-fiction")
        access_token = obtain_access_token(
            api_client,
            user.username,
            "Test-password-123!",
        )
        api_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access_token}"
        )

        response = api_client.get(reverse("tags-list"))

        assert response.status_code == 200
        returned_names = {item["name"] for item in response_items(response)}
        assert returned_names == {"my-philosophy"}

    def test_non_staff_user_cannot_modify_shared_book_catalogue(
        self, api_client, user
    ):
        access_token = obtain_access_token(
            api_client,
            user.username,
            "Test-password-123!",
        )
        api_client.credentials(
            HTTP_AUTHORIZATION=f"Bearer {access_token}"
        )

        response = api_client.post(
            reverse("book-list"),
            {"title": "A book created through the global catalogue"},
            format="json",
        )

        assert response.status_code == 403