from django.urls import path
from rest_framework.routers import DefaultRouter
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from .views import (
    AddBookView,
    AuthorViewSet,
    BookViewSet,
    BulkDeleteView,
    ManualAddBookView,
    OpenLibrarySearchView,
    ProxyCoverView,
    PublisherViewSet,
    RegisterView,
    TagViewSet,
    UserbookViewSet,
    add_book_page,
    book_info_page,
    dashboard,
    login_page,
    register_page,
    settings_page,
)


router = DefaultRouter()
router.register('authors', AuthorViewSet)
router.register('publishers', PublisherViewSet)
router.register('books', BookViewSet)
router.register('userbooks', UserbookViewSet, basename='userbooks')
router.register('tags', TagViewSet, basename='tags')


urlpatterns = [
    # Authentication
    path('register/', RegisterView.as_view(), name='register'),
    path('token/', TokenObtainPairView.as_view(), name='token_obtain_pair'),
    path('token/refresh/', TokenRefreshView.as_view(), name='token_refresh'),

    # React application API
    path('search-openlibrary/', OpenLibrarySearchView.as_view(), name='search_openlibrary'),
    path('add-book/', AddBookView.as_view(), name='add_book'),
    path('manual-add-book/', ManualAddBookView.as_view(), name='manual_add_book'),
    path('proxy-cover/', ProxyCoverView.as_view(), name='proxy_cover'),
    # Keep this before router.urls: otherwise "bulk-delete" can be
    # interpreted as the primary key in the UserbookViewSet detail route.
    path('userbooks/bulk-delete/', BulkDeleteView.as_view(), name='bulk_delete_userbooks'),

    # Legacy Django template routes. Retain until confirmed unused.
    path('', dashboard, name='dashboard'),
    path('login-page/', login_page, name='login_page'),
    path('register-page/', register_page, name='register_page'),
    path('book/<uuid:pk>/', book_info_page, name='book_info_page'),
    path('add-book-page/', add_book_page, name='add_book_page'),
    path('settings-page/', settings_page, name='settings_page'),
]

# Keep router-generated CRUD routes after the explicit custom endpoints.
urlpatterns += router.urls