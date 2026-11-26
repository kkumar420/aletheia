from urllib.parse import urlsplit

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.db import transaction
from rest_framework import serializers

from .models import Author, Book, Publisher, Tag, Userbook


User = get_user_model()


class AuthorSerializer(serializers.ModelSerializer):
    class Meta:
        model = Author
        fields = "__all__"


class PublisherSerializer(serializers.ModelSerializer):
    class Meta:
        model = Publisher
        fields = "__all__"


class BookSerializer(serializers.ModelSerializer):
    authors = AuthorSerializer(many=True, read_only=True)
    publisher = PublisherSerializer(read_only=True)

    class Meta:
        model = Book
        fields = "__all__"


class BookCreateSerializer(serializers.ModelSerializer):
    class Meta:
        model = Book
        fields = "__all__"


class TagSerializer(serializers.ModelSerializer):
    class Meta:
        model = Tag
        fields = ["id", "name"]


class UserbookDisplayMixin:
    """Shared representation helpers for a user's library entry."""

    def get_author(self, obj):
        if obj.custom_author:
            return obj.custom_author

        author = obj.book.authors.all().first()
        return author.name if author else ""

    def get_cover_image(self, obj):
        """Return an absolute URL when a request is available.

        Cloudinary and other remote storage backends already return absolute
        URLs, while local Django storage generally returns a relative URL.
        """
        image = obj.custom_cover or obj.book.cover_image
        if not image:
            return ""

        url = image.url
        if urlsplit(url).scheme in {"http", "https"}:
            return url

        request = self.context.get("request")
        return request.build_absolute_uri(url) if request else url


class UserbookSerializer(UserbookDisplayMixin, serializers.ModelSerializer):
    book_title = serializers.SerializerMethodField()
    author = serializers.SerializerMethodField()
    cover_image = serializers.SerializerMethodField()
    tags = TagSerializer(many=True, read_only=True)

    # The frontend sends tag names; ownership is always derived from the
    # Userbook being created/updated, never accepted from the request body.
    tag_names = serializers.ListField(
        child=serializers.CharField(max_length=100, allow_blank=True),
        write_only=True,
        required=False,
    )

    class Meta:
        model = Userbook
        fields = [
            "id",
            "book",
            "book_title",
            "author",
            "cover_image",
            "status",
            "rating",
            "tags",
            "tag_names",
            "ebook_file",
            "added_at",
            "start_date",
            "finish_date",
            "notes",
            "custom_title",
            "custom_author",
            "custom_cover",
        ]
        read_only_fields = ["id", "added_at"]

    def get_book_title(self, obj):
        return obj.custom_title or obj.book.title

    def validate_tag_names(self, names):
        """Trim, lowercase and deduplicate tags while preserving their order."""
        cleaned_names = []
        seen = set()

        for name in names:
            cleaned_name = name.strip().lower()
            if cleaned_name and cleaned_name not in seen:
                cleaned_names.append(cleaned_name)
                seen.add(cleaned_name)

        return cleaned_names

    def validate(self, attrs):
        """Validate date combinations for both create and partial update."""
        attrs = super().validate(attrs)

        start_date = attrs.get(
            "start_date",
            getattr(self.instance, "start_date", None),
        )
        finish_date = attrs.get(
            "finish_date",
            getattr(self.instance, "finish_date", None),
        )

        if start_date and finish_date and finish_date < start_date:
            raise serializers.ValidationError(
                {
                    "finish_date": (
                        "Finish date cannot be earlier than start date."
                    )
                }
            )

        return attrs

    @staticmethod
    def _replace_tags(instance, tag_names):
        """Replace an entry's tags using tags owned by its user."""
        tag_objects = [
            Tag.objects.get_or_create(user=instance.user, name=name)[0]
            for name in tag_names
        ]
        instance.tags.set(tag_objects)

    @transaction.atomic
    def create(self, validated_data):
        tag_names = validated_data.pop("tag_names", None)
        instance = super().create(validated_data)

        if tag_names is not None:
            self._replace_tags(instance, tag_names)

        return instance

    @transaction.atomic
    def update(self, instance, validated_data):
        tag_names = validated_data.pop("tag_names", None)
        instance = super().update(instance, validated_data)

        # Omitting tag_names leaves the current tags unchanged. Supplying an
        # empty list explicitly clears them.
        if tag_names is not None:
            self._replace_tags(instance, tag_names)

        return instance


class UserBookDashboardSerializer(
    UserbookDisplayMixin,
    serializers.ModelSerializer,
):
    title = serializers.SerializerMethodField()
    cover_image = serializers.SerializerMethodField()
    author = serializers.SerializerMethodField()
    tags = TagSerializer(many=True, read_only=True)

    class Meta:
        model = Userbook
        fields = [
            "id",
            "title",
            "cover_image",
            "author",
            "status",
            "rating",
            "tags",
            "added_at",
            "start_date",
            "finish_date",
        ]
        read_only_fields = fields

    def get_title(self, obj):
        return obj.custom_title or obj.book.title


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(
        write_only=True,
        required=True,
        validators=[validate_password],
        trim_whitespace=False,
    )
    email = serializers.EmailField(
        required=False,
        allow_blank=True,
    )

    class Meta:
        model = User
        fields = ["username", "email", "password"]

    def create(self, validated_data):
        return User.objects.create_user(
            username=validated_data["username"],
            email=validated_data.get("email", ""),
            password=validated_data["password"],
        )