import uuid

from django.contrib.auth.models import User
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.db.models import F, Q


class Author(models.Model):
    """A reusable author record that can be linked to multiple books."""

    name = models.CharField(max_length=255)

    def __str__(self):
        return self.name


class Publisher(models.Model):
    """A reusable publishing-house record."""

    name = models.CharField(max_length=255)

    def __str__(self):
        return self.name


class Tag(models.Model):
    """A tag owned by an individual user."""

    name = models.CharField(max_length=100)
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="tags",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "name"],
                name="unique_user_tag",
            ),
        ]

    def __str__(self):
        return self.name


class Book(models.Model):
    """Global book metadata shared by users who add the same book."""

    title = models.CharField(max_length=255)
    authors = models.ManyToManyField(Author)
    publisher = models.ForeignKey(
        Publisher,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )

    # Metadata fetched from OpenLibrary.
    description = models.TextField(blank=True)
    language = models.CharField(max_length=50, blank=True)
    isbn = models.CharField(max_length=20, blank=True)

    # Stored using the configured Django storage backend.
    cover_image = models.ImageField(upload_to="covers/", blank=True)

    def __str__(self):
        return self.title


class Userbook(models.Model):
    """A user's personal library entry for a globally shared book."""

    STATUS_CHOICES = [
        ("READ", "Read"),
        ("READING", "Reading"),
        ("WANT", "Want"),
        ("DNF", "Did Not Finish"),
    ]

    id = models.UUIDField(
        primary_key=True,
        default=uuid.uuid4,
        editable=False,
    )

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    book = models.ForeignKey(Book, on_delete=models.CASCADE)

    status = models.CharField(
        max_length=10,
        choices=STATUS_CHOICES,
        default="WANT",
    )
    rating = models.DecimalField(
        max_digits=2,
        decimal_places=1,
        null=True,
        blank=True,
        validators=[
            MinValueValidator(0),
            MaxValueValidator(5),
        ],
    )
    notes = models.TextField(blank=True)

    added_at = models.DateTimeField(auto_now_add=True)
    start_date = models.DateField(null=True, blank=True)
    finish_date = models.DateField(null=True, blank=True)

    ebook_file = models.FileField(
        upload_to="ebooks/",
        null=True,
        blank=True,
    )
    tags = models.ManyToManyField(Tag, blank=True)

    # Per-user overrides; these do not modify the shared Book record.
    custom_title = models.CharField(max_length=255, blank=True)
    custom_author = models.CharField(max_length=255, blank=True)
    custom_cover = models.ImageField(
        upload_to="covers/custom/",
        null=True,
        blank=True,
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "book"],
                name="unique_user_book",
            ),
            models.CheckConstraint(
                condition=(
                    Q(rating__isnull=True)
                    | (Q(rating__gte=0) & Q(rating__lte=5))
                ),
                name="userbook_rating_between_0_and_5",
            ),
            models.CheckConstraint(
                condition=(
                    Q(start_date__isnull=True)
                    | Q(finish_date__isnull=True)
                    | Q(finish_date__gte=F("start_date"))
                ),
                name="userbook_finish_after_start",
            ),
        ]

    def __str__(self):
        return f"{self.user.username} - {self.book.title}"