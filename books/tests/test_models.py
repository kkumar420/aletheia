from datetime import date
from decimal import Decimal

import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, transaction

from books.models import Author, Book, Publisher, Tag, Userbook


pytestmark = pytest.mark.django_db


class TestAuthorAndPublisher:
    def test_author_string_representation(self, author):
        assert str(author) == "Ursula K. Le Guin"

    def test_publisher_string_representation(self, publisher):
        assert str(publisher) == "Penguin Books"

    def test_book_can_have_multiple_authors(self, book, second_author):
        book.authors.add(second_author)

        assert set(book.authors.values_list("name", flat=True)) == {
            "Ursula K. Le Guin",
            "Another Author",
        }

    def test_deleting_publisher_does_not_delete_book(self, book, publisher):
        publisher.delete()

        book.refresh_from_db()
        assert Book.objects.filter(pk=book.pk).exists()
        assert book.publisher is None


class TestTag:
    def test_tag_string_representation(self, user):
        tag = Tag.objects.create(user=user, name="philosophy")

        assert str(tag) == "philosophy"

    def test_same_user_cannot_have_duplicate_tag_names(self, user):
        Tag.objects.create(user=user, name="philosophy")

        with pytest.raises(IntegrityError):
            with transaction.atomic():
                Tag.objects.create(user=user, name="philosophy")

    def test_different_users_can_have_same_tag_name(self, user, other_user):
        first = Tag.objects.create(user=user, name="fiction")
        second = Tag.objects.create(user=other_user, name="fiction")

        assert first.pk != second.pk

    def test_deleting_user_deletes_their_tags(self, user):
        tag = Tag.objects.create(user=user, name="history")
        user.delete()

        assert not Tag.objects.filter(pk=tag.pk).exists()


class TestUserbook:
    def test_userbook_has_uuid_primary_key(self, userbook):
        assert userbook.pk is not None
        assert userbook._meta.pk.get_internal_type() == "UUIDField"

    def test_status_defaults_to_want(self, userbook):
        assert userbook.status == "WANT"

    def test_string_representation(self, userbook):
        assert str(userbook) == "reader_one - The Left Hand of Darkness"

    def test_same_user_cannot_add_same_book_twice(self, user, book):
        Userbook.objects.create(user=user, book=book)

        with pytest.raises(IntegrityError):
            with transaction.atomic():
                Userbook.objects.create(user=user, book=book)

    def test_different_users_can_add_the_same_book(self, user, other_user, book):
        first = Userbook.objects.create(user=user, book=book)
        second = Userbook.objects.create(user=other_user, book=book)

        assert first.pk != second.pk
        assert Userbook.objects.filter(book=book).count() == 2

    def test_rating_validator_rejects_values_below_zero(self, userbook):
        userbook.rating = Decimal("-0.1")

        with pytest.raises(ValidationError):
            userbook.full_clean()

    def test_rating_validator_rejects_values_above_five(self, userbook):
        userbook.rating = Decimal("5.1")

        with pytest.raises(ValidationError):
            userbook.full_clean()

    @pytest.mark.parametrize("rating", [None, Decimal("0.0"), Decimal("2.5"), Decimal("5.0")])
    def test_valid_ratings_pass_model_validation(self, userbook, rating):
        userbook.rating = rating
        userbook.full_clean()

    @pytest.mark.parametrize("rating", [Decimal("-0.1"), Decimal("5.1")])
    def test_database_rejects_rating_outside_range(self, userbook, rating):
        with pytest.raises(IntegrityError):
            with transaction.atomic():
                Userbook.objects.filter(pk=userbook.pk).update(rating=rating)

    def test_finish_date_must_not_precede_start_date(self, userbook):
        userbook.start_date = date(2026, 5, 10)
        userbook.finish_date = date(2026, 5, 9)

        with pytest.raises(ValidationError):
            userbook.full_clean()

    def test_database_rejects_finish_date_before_start_date(self, userbook):
        with pytest.raises(IntegrityError):
            with transaction.atomic():
                Userbook.objects.filter(pk=userbook.pk).update(
                    start_date=date(2026, 5, 10),
                    finish_date=date(2026, 5, 9),
                )

    def test_same_start_and_finish_date_is_valid(self, userbook):
        same_day = date(2026, 5, 10)
        userbook.start_date = same_day
        userbook.finish_date = same_day
        userbook.full_clean()

    def test_deleting_user_deletes_their_userbook_entries(self, userbook, user):
        entry_id = userbook.pk
        user.delete()

        assert not Userbook.objects.filter(pk=entry_id).exists()

    def test_deleting_book_deletes_linked_userbook_entries(self, userbook, book):
        entry_id = userbook.pk
        book.delete()

        assert not Userbook.objects.filter(pk=entry_id).exists()
