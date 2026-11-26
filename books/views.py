import logging
import re
import uuid
from io import BytesIO
from urllib.parse import urlsplit

import requests
from PIL import Image, UnidentifiedImageError
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.db.models import OuterRef, Subquery, Value
from django.db.models.functions import Coalesce, NullIf
from django.http import HttpResponse
from django.shortcuts import render
from django.utils.text import slugify
from django.views.decorators.cache import never_cache
from rest_framework import filters, status, viewsets
from rest_framework.permissions import (
    AllowAny,
    BasePermission,
    IsAuthenticated,
    SAFE_METHODS,
)
from rest_framework.response import Response
from rest_framework.views import APIView
from django_filters.rest_framework import DjangoFilterBackend

from .models import Author, Book, Publisher, Tag, Userbook
from .serializers import (
    AuthorSerializer,
    BookCreateSerializer,
    BookSerializer,
    PublisherSerializer,
    RegisterSerializer,
    TagSerializer,
    UserBookDashboardSerializer,
    UserbookSerializer,
)


logger = logging.getLogger(__name__)

OPENLIBRARY_SEARCH_URL = "https://openlibrary.org/search.json"
OPENLIBRARY_COVERS_URL = "https://covers.openlibrary.org"
REQUEST_HEADERS = {
    "User-Agent": "Aletheia/1.0 (personal library app)",
}
MAX_COVER_BYTES = 8 * 1024 * 1024
MAX_MANUAL_COVER_BYTES = 8 * 1024 * 1024
MAX_BULK_DELETE_IDS = 100


# ==========================================
# Shared helpers
# ==========================================


def _first(value):
    """Return the first item from an OpenLibrary list-like field."""
    if isinstance(value, (list, tuple)):
        return value[0] if value else None
    return value


def _absolute_media_url(request, url):
    """Make relative local-media URLs usable by the separate React frontend."""
    if not url:
        return None
    if urlsplit(url).scheme in {"http", "https"}:
        return url
    return request.build_absolute_uri(url)


def _image_format(content):
    """Validate image bytes and return a safe format/content-type pair."""
    try:
        with Image.open(BytesIO(content)) as image:
            image_format = (image.format or "").upper()
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None, None

    content_types = {
        "JPEG": ("jpg", "image/jpeg"),
        "PNG": ("png", "image/png"),
        "WEBP": ("webp", "image/webp"),
        "GIF": ("gif", "image/gif"),
    }
    return content_types.get(image_format, (None, None))


def _validate_uploaded_image(uploaded_file):
    """Verify an uploaded image and return a safe extension for its actual format."""
    supported_formats = {
        "JPEG": "jpg",
        "PNG": "png",
        "WEBP": "webp",
        "GIF": "gif",
    }
    try:
        with Image.open(uploaded_file) as image:
            image_format = (image.format or "").upper()
            image.verify()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return None
    finally:
        uploaded_file.seek(0)

    return supported_formats.get(image_format)


def _download_image(url, *, timeout=12):
    """Download a bounded, valid image from a URL supplied by this module."""
    try:
        with requests.get(
            url,
            timeout=timeout,
            headers=REQUEST_HEADERS,
            stream=True,
            allow_redirects=True,
        ) as response:
            response.raise_for_status()
            chunks = []
            total_size = 0

            for chunk in response.iter_content(chunk_size=64 * 1024):
                if not chunk:
                    continue
                total_size += len(chunk)
                if total_size > MAX_COVER_BYTES:
                    logger.warning("Skipping oversized cover image from %s", url)
                    return None
                chunks.append(chunk)

            content = b"".join(chunks)
            if len(content) < 1000:
                return None

            extension, content_type = _image_format(content)
            if not extension:
                logger.warning("Skipping invalid image returned by %s", url)
                return None

            return content, extension, content_type

    except requests.RequestException as exc:
        logger.warning("Image download failed for %s: %s", url, exc)
    except (OSError, ValueError) as exc:
        logger.warning("Could not process image from %s: %s", url, exc)

    return None


def _openlibrary_cover_urls(*, cover_i=None, isbn=None, fallback_url=None):
    """Build cover URLs only from trusted OpenLibrary identifiers/hosts."""
    urls = []

    cover_id = str(cover_i or "").strip()
    if cover_id.isdigit() and len(cover_id) <= 12:
        urls.append(f"{OPENLIBRARY_COVERS_URL}/b/id/{cover_id}-M.jpg?default=false")

    isbn_value = str(isbn or "").strip()
    if isbn_value and re.fullmatch(r"[0-9Xx-]{1,20}", isbn_value):
        urls.append(
            f"{OPENLIBRARY_COVERS_URL}/b/isbn/{isbn_value}-M.jpg?default=false"
        )

    if fallback_url:
        fallback_url = str(fallback_url).strip()
        try:
            parsed = urlsplit(fallback_url)
        except ValueError:
            parsed = None
        if parsed and parsed.scheme == "https" and parsed.hostname in {
            "openlibrary.org",
            "www.openlibrary.org",
            "covers.openlibrary.org",
        }:
            urls.append(fallback_url)

    # Keep order while removing duplicate URLs.
    return list(dict.fromkeys(urls))


def _save_book_cover(book, title, urls):
    """Try OpenLibrary cover URLs and save the first valid image."""
    if book.cover_image:
        return

    for url in urls:
        downloaded = _download_image(url)
        if not downloaded:
            continue

        content, extension, _content_type = downloaded
        safe_title = slugify(title)[:40] or "book"
        filename = f"cover_{safe_title}_{uuid.uuid4().hex[:8]}.{extension}"

        try:
            book.cover_image.save(
                filename,
                ContentFile(content),
                save=True,
            )
            return
        except Exception:
            # External storage (including Cloudinary) should not prevent the
            # user from adding the book to their library.
            logger.exception("Cover storage failed for book '%s'", title)
            return


class IsAuthenticatedReadOnlyOrStaff(BasePermission):
    """Authenticated users may read the shared catalogue; only staff may edit it."""

    def has_permission(self, request, view):
        user = request.user
        if not user or not user.is_authenticated:
            return False
        return request.method in SAFE_METHODS or user.is_staff


# ==========================================
# 1. Standard Model ViewSets (CRUD APIs)
# ==========================================


class AuthorViewSet(viewsets.ModelViewSet):
    queryset = Author.objects.all()
    serializer_class = AuthorSerializer
    permission_classes = [IsAuthenticatedReadOnlyOrStaff]
    search_fields = ["name"]
    filter_backends = [filters.SearchFilter]


class PublisherViewSet(viewsets.ModelViewSet):
    queryset = Publisher.objects.all()
    serializer_class = PublisherSerializer
    permission_classes = [IsAuthenticatedReadOnlyOrStaff]
    search_fields = ["name"]
    filter_backends = [filters.SearchFilter]


class BookViewSet(viewsets.ModelViewSet):
    queryset = Book.objects.select_related("publisher").prefetch_related("authors")
    permission_classes = [IsAuthenticatedReadOnlyOrStaff]
    search_fields = ["title", "authors__name"]
    filter_backends = [filters.SearchFilter]

    def get_serializer_class(self):
        if self.action in {"create", "update", "partial_update"}:
            return BookCreateSerializer
        return BookSerializer


class TagViewSet(viewsets.ModelViewSet):
    serializer_class = TagSerializer
    permission_classes = [IsAuthenticated]

    def get_queryset(self):
        return Tag.objects.filter(user=self.request.user).order_by("name", "id")

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)


class UserbookViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    filter_backends = [
        DjangoFilterBackend,
        filters.SearchFilter,
        filters.OrderingFilter,
    ]
    filterset_fields = ["tags"]
    search_fields = [
        "effective_title",
        "effective_author",
        "book__authors__name",
        "tags__name",
    ]
    ordering_fields = [
        "added_at",
        "status",
        "rating",
        "start_date",
        "finish_date",
        "effective_title",
        "effective_author",
    ]
    ordering = ["-added_at"]

    def get_queryset(self):
        """Return only this user's books, with display-aware search annotations."""
        queryset = Userbook.objects.filter(user=self.request.user)

        status_param = self.request.query_params.get("status")
        if status_param:
            statuses = [value.strip() for value in status_param.split(",") if value.strip()]
            if statuses:
                queryset = queryset.filter(status__in=statuses)

        # Use a scalar subquery for the first author. A direct M2M join here
        # can duplicate Userbook rows when a book has multiple authors.
        first_author_name = Subquery(
            Book.authors.through.objects.filter(
                book_id=OuterRef("book_id")
            )
            .order_by("author_id")
            .values("author__name")[:1]
        )

        return (
            queryset.select_related("book")
            .prefetch_related("book__authors", "tags")
            .annotate(
                effective_title=Coalesce(
                    NullIf("custom_title", Value("")),
                    "book__title",
                ),
                effective_author=Coalesce(
                    NullIf("custom_author", Value("")),
                    first_author_name,
                ),
            )
            .distinct()
        )

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    def get_serializer_class(self):
        if self.action == "list":
            return UserBookDashboardSerializer
        return UserbookSerializer


# ==========================================
# 2. Custom API Views (Authentication & External APIs)
# ==========================================


class RegisterView(APIView):
    """Create an account without requiring an existing access token."""

    permission_classes = [AllowAny]

    def post(self, request):
        serializer = RegisterSerializer(data=request.data)
        if serializer.is_valid():
            serializer.save()
            return Response(
                {"message": "User created successfully"},
                status=status.HTTP_201_CREATED,
            )
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


class OpenLibrarySearchView(APIView):
    """Authenticated proxy for OpenLibrary's book-search endpoint."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        query = request.query_params.get("q", "").strip()
        title = request.query_params.get("title", "").strip()
        author = request.query_params.get("author", "").strip()
        isbn = request.query_params.get("isbn", "").strip()
        language = request.query_params.get("language", "").strip()

        if not any((query, title, author, isbn, language)):
            return Response(
                {"error": "A search query must be provided"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            page_index = int(request.query_params.get("page", "1"))
            if page_index < 1:
                raise ValueError
        except (TypeError, ValueError):
            return Response(
                {"error": "Page must be a positive integer."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        api_params = {
            "page": page_index,
            "limit": 5,
            "fields": "title,author_name,publisher,language,isbn,cover_i,key",
        }
        for key, value in (
            ("q", query),
            ("title", title),
            ("author", author),
            ("isbn", isbn),
            ("language", language),
        ):
            if value:
                api_params[key] = value

        try:
            response = requests.get(
                OPENLIBRARY_SEARCH_URL,
                params=api_params,
                timeout=10,
                headers=REQUEST_HEADERS,
            )
            response.raise_for_status()
            data = response.json()
        except requests.RequestException:
            logger.exception("OpenLibrary search request failed")
            return Response(
                {"error": "Failed to fetch data from OpenLibrary."},
                status=status.HTTP_502_BAD_GATEWAY,
            )
        except ValueError:
            logger.exception("OpenLibrary returned invalid JSON")
            return Response(
                {"error": "OpenLibrary returned an invalid response."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        results = []
        docs = data.get("docs", []) if isinstance(data, dict) else []
        for book_data in docs:
            if not isinstance(book_data, dict):
                continue

            book_title = _first(book_data.get("title"))
            isbn_value = _first(book_data.get("isbn"))
            author_name = _first(book_data.get("author_name"))
            local_cover = None

            local_book = None
            if isbn_value:
                local_book = Book.objects.filter(isbn=isbn_value).first()
            if not local_book and book_title and author_name:
                local_book = (
                    Book.objects.filter(
                        title=book_title,
                        authors__name=author_name,
                    )
                    .distinct()
                    .first()
                )

            if local_book and local_book.cover_image:
                try:
                    local_cover = _absolute_media_url(
                        request,
                        local_book.cover_image.url,
                    )
                except (ValueError, OSError):
                    logger.warning(
                        "Could not resolve stored cover URL for book %s",
                        local_book.pk,
                    )

            results.append(
                {
                    "title": book_title,
                    "author_name": author_name,
                    "publisher": _first(book_data.get("publisher")),
                    "isbn": isbn_value,
                    "cover_i": book_data.get("cover_i"),
                    "key": book_data.get("key"),
                    "local_cover": local_cover,
                }
            )

        return Response(results)


class ProxyCoverView(APIView):
    """Proxy a validated OpenLibrary cover image for authenticated clients."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        cover_i = request.query_params.get("cover_i")
        isbn = request.query_params.get("isbn")
        urls = _openlibrary_cover_urls(cover_i=cover_i, isbn=isbn)

        if not urls:
            return HttpResponse(status=status.HTTP_400_BAD_REQUEST)

        for url in urls:
            downloaded = _download_image(url, timeout=5)
            if not downloaded:
                continue

            content, _extension, content_type = downloaded
            response = HttpResponse(content, content_type=content_type)
            response["Cache-Control"] = "private, max-age=86400"
            response["X-Content-Type-Options"] = "nosniff"
            return response

        return HttpResponse(status=status.HTTP_404_NOT_FOUND)


class AddBookView(APIView):
    """Add an OpenLibrary search result to the global catalogue and user's shelf."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        title = request.data.get("title")
        author_name = request.data.get("author", "")
        publisher_name = request.data.get("publisher", "")
        isbn = request.data.get("isbn", "")
        cover_i = request.data.get("cover_i", "")
        cover_image_url = request.data.get("cover_image", "")

        if not isinstance(title, str) or not title.strip():
            return Response(
                {"error": "Title required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        title = title.strip()
        if len(title) > 255:
            return Response(
                {"error": "Title cannot exceed 255 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not isinstance(author_name, str) or not isinstance(publisher_name, str):
            return Response(
                {"error": "Author and publisher must be text values."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if isbn is not None and not isinstance(isbn, str):
            return Response(
                {"error": "ISBN must be a text value."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        author_name = author_name.strip()
        publisher_name = publisher_name.strip()
        isbn = (isbn or "").strip()
        if len(author_name) > 255 or len(publisher_name) > 255 or len(isbn) > 20:
            return Response(
                {"error": "Author, publisher or ISBN exceeds the allowed length."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                author = None
                if author_name:
                    author, _ = Author.objects.get_or_create(name=author_name)

                publisher = None
                if publisher_name:
                    publisher, _ = Publisher.objects.get_or_create(name=publisher_name)

                book = None
                if isbn:
                    book = Book.objects.filter(isbn=isbn).first()
                if book is None and author is not None:
                    book = (
                        Book.objects.filter(title__iexact=title, authors=author)
                        .distinct()
                        .first()
                    )

                if book is None:
                    book = Book.objects.create(
                        title=title,
                        publisher=publisher,
                        isbn=isbn,
                    )
                    if author is not None:
                        book.authors.add(author)
                else:
                    if author is not None and not book.authors.filter(pk=author.pk).exists():
                        book.authors.add(author)
                    if publisher is not None and book.publisher_id is None:
                        book.publisher = publisher
                        book.save(update_fields=["publisher"])

                userbook, created = Userbook.objects.get_or_create(
                    user=request.user,
                    book=book,
                    defaults={"status": "WANT"},
                )
        except IntegrityError:
            # The unique (user, book) constraint protects against concurrent
            # duplicate submissions. Resolve the winning row if it exists.
            book = (
                Book.objects.filter(isbn=isbn).first()
                if isbn
                else None
            )
            if book is None or not Userbook.objects.filter(
                user=request.user,
                book=book,
            ).exists():
                logger.exception("Could not add book to user library")
                return Response(
                    {"error": "Could not add this book. Please try again."},
                    status=status.HTTP_409_CONFLICT,
                )
            userbook = Userbook.objects.get(user=request.user, book=book)
            created = False

        if not created:
            return Response(
                {"detail": "This book is already in your library!"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Cover downloads/storage are best-effort and deliberately happen
        # after the database transaction. OpenLibrary or Cloudinary outages
        # should not undo the user's library entry.
        if not book.cover_image:
            cover_urls = _openlibrary_cover_urls(
                cover_i=cover_i,
                isbn=isbn,
                fallback_url=cover_image_url,
            )
            _save_book_cover(book, title, cover_urls)

        return Response(
            {
                "message": "Book added successfully",
                "book_id": book.id,
                "userbook_id": str(userbook.id),
            },
            status=status.HTTP_201_CREATED,
        )


class ManualAddBookView(APIView):
    """Add a manually entered book and optional personal cover image."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        title = request.data.get("title", "")
        author_name = request.data.get("author", "")
        cover = request.FILES.get("cover")

        if not isinstance(title, str) or not title.strip():
            return Response(
                {"error": "Title is required"},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if not isinstance(author_name, str):
            return Response(
                {"error": "Author must be a text value."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        title = title.strip()
        author_name = author_name.strip()
        if len(title) > 255 or len(author_name) > 255:
            return Response(
                {"error": "Title and author must not exceed 255 characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        cover_extension = None
        if cover:
            if cover.size > MAX_MANUAL_COVER_BYTES:
                return Response(
                    {"error": "Cover image must be 8 MB or smaller."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            cover_extension = _validate_uploaded_image(cover)
            if not cover_extension:
                return Response(
                    {"error": "The uploaded cover must be a valid JPEG, PNG, WEBP or GIF image."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # When no author is supplied there is no global author/book pair to
        # use for deduplication. Check this user's manual entries before
        # creating another global Book row.
        existing_manual_entry = Userbook.objects.filter(
            user=request.user,
            custom_title__iexact=title,
            custom_author__iexact=author_name,
        ).first()
        if existing_manual_entry:
            return Response(
                {"detail": "This book is already in your library!"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with transaction.atomic():
                author_obj = None
                if author_name:
                    author_obj, _ = Author.objects.get_or_create(name=author_name)

                book = None
                if author_obj is not None:
                    book = (
                        Book.objects.filter(title__iexact=title, authors=author_obj)
                        .distinct()
                        .first()
                    )

                if book is None:
                    book = Book.objects.create(title=title)
                    if author_obj is not None:
                        book.authors.add(author_obj)

                userbook, created = Userbook.objects.get_or_create(
                    user=request.user,
                    book=book,
                    defaults={
                        "status": "WANT",
                        "custom_title": title,
                        "custom_author": author_name,
                    },
                )
        except IntegrityError:
            logger.exception("Could not create manually added book")
            return Response(
                {"error": "Could not add this book. Please try again."},
                status=status.HTTP_409_CONFLICT,
            )

        if not created:
            return Response(
                {"detail": "This book is already in your library!"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if cover:
            try:
                filename = f"custom_cover_{uuid.uuid4().hex}.{cover_extension}"
                userbook.custom_cover.save(filename, cover, save=True)
            except Exception:
                # Keep the library entry even if remote media storage is down.
                logger.exception(
                    "Cover upload failed for manually added book %s",
                    userbook.pk,
                )

        return Response(
            {
                "message": "Book added manually",
                "userbook_id": str(userbook.id),
            },
            status=status.HTTP_201_CREATED,
        )


class BulkDeleteView(APIView):
    """Delete multiple library entries belonging to the authenticated user."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        raw_ids = request.data.get("ids")
        if not isinstance(raw_ids, list) or not raw_ids:
            return Response(
                {"error": "A non-empty list of IDs is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(raw_ids) > MAX_BULK_DELETE_IDS:
            return Response(
                {"error": f"You can delete at most {MAX_BULK_DELETE_IDS} books at once."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            ids = list(dict.fromkeys(uuid.UUID(str(value)) for value in raw_ids))
        except (TypeError, ValueError, AttributeError):
            return Response(
                {"error": "One or more book IDs are invalid."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        queryset = Userbook.objects.filter(user=request.user, id__in=ids)
        deleted_count = queryset.count()
        if deleted_count:
            queryset.delete()

        return Response({"deleted": deleted_count}, status=status.HTTP_200_OK)


# ==========================================
# 3. Legacy HTML Template Views
# ==========================================


@never_cache
def dashboard(request):
    return render(request, "books/dashboard.html")


def login_page(request):
    return render(request, "books/login.html")


@never_cache
def book_info_page(request, pk):
    return render(request, "books/book_info.html", {"book_id": pk})


@never_cache
def add_book_page(request):
    return render(request, "books/add_book.html")


@never_cache
def settings_page(request):
    return render(request, "books/settings.html")


def register_page(request):
    return render(request, "books/register.html")