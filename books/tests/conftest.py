import pytest
from django.contrib.auth import get_user_model

from books.models import Author, Book, Publisher, Userbook


@pytest.fixture
def user(db):
    """A normal library user."""
    return get_user_model().objects.create_user(
        username="reader_one",
        email="reader_one@example.com",
        password="Test-password-123!",
    )


@pytest.fixture
def other_user(db):
    """A second user for ownership and isolation tests."""
    return get_user_model().objects.create_user(
        username="reader_two",
        email="reader_two@example.com",
        password="Test-password-456!",
    )


@pytest.fixture
def author(db):
    return Author.objects.create(name="Ursula K. Le Guin")


@pytest.fixture
def second_author(db):
    return Author.objects.create(name="Another Author")


@pytest.fixture
def publisher(db):
    return Publisher.objects.create(name="Penguin Books")


@pytest.fixture
def book(db, author, publisher):
    instance = Book.objects.create(
        title="The Left Hand of Darkness",
        publisher=publisher,
        isbn="9780441478125",
    )
    instance.authors.add(author)
    return instance


@pytest.fixture
def userbook(user, book):
    return Userbook.objects.create(
        user=user,
        book=book,
    )


@pytest.fixture(autouse=True)
def disable_ssl_redirect_for_tests(settings):
    settings.SECURE_SSL_REDIRECT = False
