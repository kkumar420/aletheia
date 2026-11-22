import {
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from 'react'
import { Link } from 'react-router'
import api from '../api/client'
import BookCard from '../components/BookCard'
import BookListRow from '../components/BookListRow'

const statusOptions = [
    { value: 'ALL', label: 'All Books' },
    { value: 'WANT', label: 'Want To Read' },
    { value: 'READING', label: 'Reading' },
    { value: 'READ', label: 'Finished' },
    { value: 'DNF', label: 'Did Not Finish' },
]

const sortOptions = [
    { value: 'date_added', label: 'Date Added' },
    { value: 'title', label: 'Title' },
    { value: 'rating', label: 'Rating' },
    { value: 'start_date', label: 'Start Date' },
    { value: 'finish_date', label: 'Finish Date' },
]

const CARD_SIZE_MIN = 180
const CARD_SIZE_MAX = 280
const CARD_SIZE_STEP = 10
const CARD_SIZE_DEFAULT = 220

// Preferences are optional; the dashboard should still work if storage is unavailable.
function getPreference(key) {
    try {
        return window.localStorage.getItem(key)
    } catch {
        return null
    }
}

function savePreference(key, value) {
    try {
        window.localStorage.setItem(key, value)
    } catch {
        // Keep the in-memory preference even when the browser blocks storage.
    }
}

function getBookTitle(book) {
    return book.title || book.book_title || book.custom_title || ''
}

function getBookSortValue(book, property) {
    switch (property) {
        case 'title':
            return getBookTitle(book).toLocaleLowerCase()

        case 'rating': {
            if (book.rating === null || book.rating === undefined || book.rating === '') {
                return null
            }

            const rating = Number(book.rating)
            return Number.isFinite(rating) ? rating : null
        }

        case 'start_date':
        case 'finish_date':
        case 'date_added': {
            const field = {
                start_date: 'start_date',
                finish_date: 'finish_date',
                date_added: 'added_at',
            }[property]

            if (!book[field]) return null

            const timestamp = Date.parse(book[field])
            return Number.isFinite(timestamp) ? timestamp : null
        }

        default:
            return null
    }
}

function getInitialCardSize() {
    const saved = getPreference('dashboardCardSize')

    if (saved === null) return CARD_SIZE_DEFAULT

    const parsed = Number(saved)

    if (!Number.isFinite(parsed)) return CARD_SIZE_DEFAULT

    const bounded = Math.min(
        CARD_SIZE_MAX,
        Math.max(CARD_SIZE_MIN, parsed)
    )

    return CARD_SIZE_MIN +
        Math.round((bounded - CARD_SIZE_MIN) / CARD_SIZE_STEP) *
        CARD_SIZE_STEP
}

function getInitialSortProperty() {
    const saved = getPreference('dashboardSortProp')

    return sortOptions.some(option => option.value === saved)
        ? saved
        : 'date_added'
}

function getInitialSortDirection() {
    const saved = getPreference('dashboardSortDir')

    return saved === 'asc' ? 'asc' : 'desc'
}

function DashboardPage() {
    const [books, setBooks] = useState([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState('')

    const [searchQuery, setSearchQuery] = useState('')
    const [selectedStatuses, setSelectedStatuses] = useState([])
    const [selectedTags, setSelectedTags] = useState([])

    const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
        () => getPreference('dashboardSidebarCollapsed') === 'true'
    )

    const [view, setView] = useState(() =>
        getPreference('dashboardView') === 'list'
            ? 'list'
            : 'grid'
    )

    const [cardSize, setCardSize] = useState(getInitialCardSize)

    const [sortProperty, setSortProperty] = useState(getInitialSortProperty)
    const [sortDirection, setSortDirection] = useState(getInitialSortDirection)

    const [sortMenuOpen, setSortMenuOpen] = useState(false)
    const sortControlRef = useRef(null)
    const sortTriggerRef = useRef(null)

    const searchRef = useRef(null)
    const bookGridRef = useRef(null)
    const previousCardRectsRef = useRef(null)
    const cardResizeAnimationsRef = useRef(new WeakMap())

    // Build a unique list of tags used in the library.
    const availableTags = useMemo(() => {
        const tags = new Map()

        books.forEach(book => {
            book.tags?.forEach(tag => {
                tags.set(tag.id, tag)
            })
        })

        return [...tags.values()].sort((a, b) =>
            a.name.localeCompare(b.name)
        )
    }, [books])

    // Fetch the user's library.
    useEffect(() => {
        let cancelled = false

        async function loadBooks() {
            try {
                const response = await api.get('/userbooks/')

                if (!cancelled) {
                    setBooks(Array.isArray(response.data) ? response.data : [])
                }
            } catch (err) {
                if (!cancelled) {
                    setError(
                        err.response?.data?.detail ||
                        'Failed to load your library. Please try again.'
                    )
                }
            } finally {
                if (!cancelled) {
                    setIsLoading(false)
                }
            }
        }

        loadBooks()

        return () => {
            cancelled = true
        }
    }, [])

    // Close the sort menu when clicking outside it.
    useEffect(() => {
        if (!sortMenuOpen) return

        function handleOutsideClick(event) {
            if (!sortControlRef.current?.contains(event.target)) {
                setSortMenuOpen(false)
            }
        }

        document.addEventListener('pointerdown', handleOutsideClick)

        return () => {
            document.removeEventListener('pointerdown', handleOutsideClick)
        }
    }, [sortMenuOpen])

    // Filter controls.
    function toggleStatus(status) {
        if (status === 'ALL') {
            setSelectedStatuses([])
            return
        }

        setSelectedStatuses(current =>
            current.includes(status)
                ? current.filter(item => item !== status)
                : [...current, status]
        )
    }

    function toggleTag(tagId) {
        setSelectedTags(current =>
            current.includes(tagId)
                ? current.filter(id => id !== tagId)
                : [...current, tagId]
        )
    }

    function toggleSidebar() {
        const next = !isSidebarCollapsed

        setIsSidebarCollapsed(next)
        savePreference('dashboardSidebarCollapsed', String(next))
    }

    function changeView(nextView) {
        if (nextView === view) return

        setView(nextView)
        savePreference('dashboardView', nextView)
    }

    function handleCardSizeChange(event) {
        const nextSize = Number(event.currentTarget.value)
        const cards = bookGridRef.current?.querySelectorAll('.book-card')

        if (cards) {
            // Stop only the previous card-size animations before measuring layout.
            cards.forEach(card => {
                const animation = cardResizeAnimationsRef.current.get(card)

                if (animation) {
                    animation.cancel()
                    cardResizeAnimationsRef.current.delete(card)
                }
            })
        }

        previousCardRectsRef.current = cards
            ? new Map(
                Array.from(cards, card => [
                    card,
                    card.getBoundingClientRect(),
                ])
            )
            : null

        setCardSize(nextSize)
        savePreference('dashboardCardSize', String(nextSize))
    }

    // Animate the grid's reflow without interfering with unrelated card animations.
    useLayoutEffect(() => {
        const previousRects = previousCardRectsRef.current

        if (!previousRects) return

        previousCardRectsRef.current = null

        if (
            window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
            typeof Element.prototype.animate !== 'function'
        ) {
            return
        }

        const cards = bookGridRef.current?.querySelectorAll('.book-card')

        if (!cards) return

        cards.forEach(card => {
            const previous = previousRects.get(card)

            if (!previous) return

            const next = card.getBoundingClientRect()

            if (!next.width || !next.height) return

            const deltaX = previous.left - next.left
            const deltaY = previous.top - next.top
            const scaleX = previous.width / next.width
            const scaleY = previous.height / next.height

            const animation = card.animate(
                [
                    {
                        transformOrigin: 'top left',
                        transform: `translate(${deltaX}px, ${deltaY}px) scale(${scaleX}, ${scaleY})`,
                    },
                    {
                        transformOrigin: 'top left',
                        transform: 'translate(0, 0) scale(1, 1)',
                    },
                ],
                {
                    duration: 220,
                    easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
                }
            )

            cardResizeAnimationsRef.current.set(card, animation)

            animation.onfinish = () => {
                if (cardResizeAnimationsRef.current.get(card) === animation) {
                    cardResizeAnimationsRef.current.delete(card)
                }
            }
        })
    }, [cardSize])

    function clearAllFilters() {
        setSearchQuery('')
        setSelectedStatuses([])
        setSelectedTags([])
        searchRef.current?.blur()
    }

    const hasActiveFilters =
        Boolean(searchQuery.trim()) ||
        selectedStatuses.length > 0 ||
        selectedTags.length > 0

    // Escape clears search, status and tag filters.
    useEffect(() => {
        function handleKeyDown(event) {
            if (event.key !== 'Escape') return

            if (sortMenuOpen) {
                event.preventDefault()
                setSortMenuOpen(false)
                sortTriggerRef.current?.focus()
                return
            }

            if (!hasActiveFilters) return

            event.preventDefault()
            setSearchQuery('')
            setSelectedStatuses([])
            setSelectedTags([])
            searchRef.current?.blur()
        }

        window.addEventListener('keydown', handleKeyDown)

        return () => {
            window.removeEventListener('keydown', handleKeyDown)
        }
    }, [hasActiveFilters, sortMenuOpen])

    // Sorting controls.
    function handleSortChange(property) {
        setSortProperty(property)
        savePreference('dashboardSortProp', property)
    }

    function toggleSortDirection() {
        const direction = sortDirection === 'asc' ? 'desc' : 'asc'

        setSortDirection(direction)
        savePreference('dashboardSortDir', direction)
    }

    const sortDirectionLabel = (() => {
        if (sortProperty === 'title') {
            return sortDirection === 'asc' ? 'A–Z' : 'Z–A'
        }

        if (sortProperty === 'rating') {
            return sortDirection === 'asc' ? 'Low to high' : 'High to low'
        }

        return sortDirection === 'asc' ? 'Oldest first' : 'Newest first'
    })()

    // Catch clicks on tags inside a BookCard before the card's
    // own click handler navigates to the details page.
    function handleBookGridClickCapture(event) {
        const target = event.target

        if (!(target instanceof Element)) {
            return
        }

        const chip = target.closest('.tag-chip')

        if (!chip) {
            return
        }

        const tagId = chip.dataset.tagId
        const tagName = (
            chip.dataset.tag ||
            chip.textContent ||
            ''
        ).replace(/^#/, '').trim().toLowerCase()

        const matchedTag = availableTags.find(tag =>
            (tagId && String(tag.id) === tagId) ||
            tag.name.toLowerCase() === tagName
        )

        if (!matchedTag) {
            return
        }

        event.preventDefault()
        event.stopPropagation()
        toggleTag(matchedTag.id)
    }

    // Filter and sort books.
    const displayedBooks = useMemo(() => {
        const query = searchQuery.trim().toLocaleLowerCase()

        const result = books.filter(book => {
            const title = getBookTitle(book).toLocaleLowerCase()
            const author = (book.author || '').toLocaleLowerCase()

            const matchesStatus =
                selectedStatuses.length === 0 ||
                selectedStatuses.includes(book.status)

            const matchesSearch =
                title.includes(query) ||
                author.includes(query)

            // Multiple selected tags use AND filtering:
            // a book must contain every selected tag.
            const matchesTags =
                selectedTags.length === 0 ||
                selectedTags.every(tagId =>
                    book.tags?.some(tag => tag.id === tagId)
                )

            return matchesStatus && matchesSearch && matchesTags
        })

        result.sort((a, b) => {
            const valueA = getBookSortValue(a, sortProperty)
            const valueB = getBookSortValue(b, sortProperty)

            // Keep missing ratings/dates at the bottom in either direction.
            const aIsMissing = valueA === null
            const bIsMissing = valueB === null

            if (aIsMissing && bIsMissing) return 0
            if (aIsMissing) return 1
            if (bIsMissing) return -1

            let comparison

            if (typeof valueA === 'string' && typeof valueB === 'string') {
                comparison = valueA.localeCompare(valueB, undefined, {
                    numeric: true,
                    sensitivity: 'base',
                })
            } else {
                comparison = valueA < valueB ? -1 : valueA > valueB ? 1 : 0
            }

            return sortDirection === 'asc' ? comparison : -comparison
        })

        return result
    }, [
        books,
        searchQuery,
        selectedStatuses,
        selectedTags,
        sortProperty,
        sortDirection,
    ])

    return (
        <div className={`dashboard ${isSidebarCollapsed ? 'dashboard--sidebar-collapsed' : ''}`}>

            {/* Sidebar */}
            <aside
                className="sidebar"
                id="dashboard-sidebar"
                aria-hidden={isSidebarCollapsed}
                inert={isSidebarCollapsed}
            >

                <div className="sidebar__brand">
                    <div className="sidebar__logo-mark">
                        <img
                            src="/images/aletheia-logo.png"
                            alt="Aletheia"
                            className="sidebar__logo-img"
                        />
                    </div>

                    <h1>Aletheia</h1>
                    <p>Personal Library</p>
                </div>

                {/* Status filters */}
                <section className="sidebar__section">
                    <div className="sidebar__section-heading">
                        <h2 className="sidebar__heading">My Library</h2>
                    </div>

                    <ul className="status-links">
                        {statusOptions.map(option => {
                            const isActive =
                                option.value === 'ALL'
                                    ? selectedStatuses.length === 0
                                    : selectedStatuses.includes(option.value)

                            return (
                                <li key={option.value}>
                                    <button
                                        type="button"
                                        className={`status-item ${isActive ? 'active' : ''}`}
                                        onClick={() => toggleStatus(option.value)}
                                    >
                                        <span>{option.label}</span>
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                </section>

                {/* Tag filters */}
                <section className="sidebar__section sidebar__section--tags">
                    <div className="sidebar__section-heading">
                        <h2 className="sidebar__heading">Tags</h2>

                        {selectedTags.length > 0 && (
                            <button
                                type="button"
                                className="sidebar__clear-btn"
                                onClick={() => setSelectedTags([])}
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    {availableTags.length > 0 ? (
                        <div className="tag-filters">
                            {availableTags.map(tag => (
                                <button
                                    key={tag.id}
                                    type="button"
                                    className={`tag-chip ${
                                        selectedTags.includes(tag.id)
                                            ? 'is-selected'
                                            : ''
                                    }`}
                                    onClick={() => toggleTag(tag.id)}
                                >
                                    #{tag.name}
                                </button>
                            ))}
                        </div>
                    ) : (
                        <p className="sidebar__empty-tags">
                            Your tags will appear here.
                        </p>
                    )}
                </section>

                <div className="sidebar__footer">
                    <span className="sidebar__footer-mark">A</span>
                    <span>Your personal reading space</span>
                </div>
            </aside>

            {/* Main content */}
            <main className="dashboard__main">

                {/* Top toolbar */}
                <header className="topbar dashboard-topbar">

                    <button
                        type="button"
                        className="sidebar-toggle"
                        onClick={toggleSidebar}
                        aria-label={isSidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                        aria-expanded={!isSidebarCollapsed}
                        aria-controls="dashboard-sidebar"
                        title={isSidebarCollapsed ? 'Show sidebar' : 'Hide sidebar'}
                    >
                        <svg
                            viewBox="0 0 24 24"
                            width="20"
                            height="20"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.7"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <rect x="3" y="4" width="18" height="16" rx="2" />
                            <path d="M9 4v16" />
                            <path d={isSidebarCollapsed ? 'm13 9 3 3-3 3' : 'm16 9-3 3 3 3'} />
                        </svg>
                    </button>


                    {/* Search */}
                    <div className="topbar__search dashboard-search">
                        <svg
                            className="dashboard-search__icon"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                        >
                            <circle cx="11" cy="11" r="7" />
                            <path d="m20 20-4-4" />
                        </svg>

                        <input
                            ref={searchRef}
                            type="search"
                            className="input"
                            placeholder="Search your library by title or author..."
                            aria-label="Search books by title or author"
                            value={searchQuery}
                            onChange={event => setSearchQuery(event.target.value)}
                        />

                        {searchQuery && (
                            <button
                                type="button"
                                className="search-clear-btn is-visible"
                                title="Clear search"
                                aria-label="Clear search"
                                onClick={() => setSearchQuery('')}
                            >
                                ×
                            </button>
                        )}

                        {!searchQuery && (
                            <kbd className="dashboard-search__shortcut">
                                ESC
                            </kbd>
                        )}
                    </div>

                    <div className="topbar__actions dashboard-topbar__actions">

                        {/* Grid / List switch */}
                        <div
                            className="dashboard-view-switch"
                            role="group"
                            aria-label="Library view"
                        >
                            <button
                                type="button"
                                className={`dashboard-view-switch__button ${
                                    view === 'grid' ? 'is-active' : ''
                                }`}
                                onClick={() => changeView('grid')}
                                aria-label="Grid view"
                                aria-pressed={view === 'grid'}
                                title="Grid view"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <rect x="3" y="3" width="7" height="7" rx="1" />
                                    <rect x="14" y="3" width="7" height="7" rx="1" />
                                    <rect x="3" y="14" width="7" height="7" rx="1" />
                                    <rect x="14" y="14" width="7" height="7" rx="1" />
                                </svg>
                            </button>

                            <button
                                type="button"
                                className={`dashboard-view-switch__button ${
                                    view === 'list' ? 'is-active' : ''
                                }`}
                                onClick={() => changeView('list')}
                                aria-label="List view"
                                aria-pressed={view === 'list'}
                                title="List view"
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M9 5h12M9 12h12M9 19h12" />
                                    <path d="M3 5h.01M3 12h.01M3 19h.01" />
                                </svg>
                            </button>
                        </div>


                        {/* Unified sort control */}
                        <div className="sort-control" ref={sortControlRef}>
                            <span className="sort-control__label">SORT</span>

                            <div className="sort-control__picker">
                                <button
                                    ref={sortTriggerRef}
                                    type="button"
                                    className="sort-control__trigger"
                                    onClick={() => setSortMenuOpen(previous => !previous)}
                                    aria-expanded={sortMenuOpen}
                                    aria-label={`Sort by ${sortOptions.find(
                                        option => option.value === sortProperty
                                    )?.label || 'Date Added'}`}
                                >
                                    <span>
                                        {sortOptions.find(
                                            option => option.value === sortProperty
                                        )?.label || 'Date Added'}
                                    </span>

                                    <svg viewBox="0 0 20 20" fill="none"
                                        stroke="currentColor" strokeWidth="1.8">
                                        <path d="m5 7 5 5 5-5" />
                                    </svg>
                                </button>

                                {sortMenuOpen && (
                                    <div
                                        className="sort-control__menu"
                                        id="dashboard-sort-options"
                                        role="group"
                                        aria-label="Sort by"
                                    >
                                        <span className="sort-control__menu-heading">
                                            SORT BY
                                        </span>

                                        {sortOptions.map(option => {
                                            const isSelected = sortProperty === option.value

                                            return (
                                                <button
                                                    key={option.value}
                                                    type="button"
                                                    aria-pressed={isSelected}
                                                    className={`sort-control__option ${
                                                        isSelected ? 'is-active' : ''
                                                    }`}
                                                    onClick={() => {
                                                        handleSortChange(option.value)
                                                        setSortMenuOpen(false)
                                                        sortTriggerRef.current?.focus()
                                                    }}
                                                >
                                                    <span>{option.label}</span>

                                                    <span className="sort-control__check">
                                                        {isSelected ? '✓' : ''}
                                                    </span>
                                                </button>
                                            )
                                        })}
                                    </div>
                                )}
                            </div>

                            <button
                                type="button"
                                className="sort-control__direction"
                                onClick={toggleSortDirection}
                                title={`Currently ${sortDirectionLabel}. Reverse sort order.`}
                                aria-label={`Reverse sort order. Currently ${sortDirectionLabel}`}
                            >
                                <svg
                                    viewBox="0 0 20 20"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.8"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    {sortDirection === 'asc' ? (
                                        <path d="M10 16V4m0 0L5 9m5-5 5 5" />
                                    ) : (
                                        <path d="M10 4v12m0 0 5-5m-5 5-5-5" />
                                    )}
                                </svg>

                                <span>{sortDirectionLabel}</span>
                            </button>
                        </div>

                        <div className="dashboard-topbar__divider" />

                        <Link
                            to="/settings"
                            className="dashboard-action dashboard-action--settings"
                        >
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.7"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <circle cx="12" cy="12" r="3" />
                                <path d="m19.4 15 .1.1a1.7 1.7 0 0 1-2.4 2.4l-.1-.1a1.7 1.7 0 0 0-2.9 1.2v.2a1.7 1.7 0 0 1-3.4 0v-.2a1.7 1.7 0 0 0-2.9-1.2l-.1.1a1.7 1.7 0 1 1-2.4-2.4l.1-.1a1.7 1.7 0 0 0-1.2-2.9H4a1.7 1.7 0 0 1 0-3.4h.2a1.7 1.7 0 0 0 1.2-2.9l-.1-.1a1.7 1.7 0 1 1 2.4-2.4l.1.1a1.7 1.7 0 0 0 2.9-1.2V4a1.7 1.7 0 0 1 3.4 0v.2a1.7 1.7 0 0 0 2.9 1.2l.1-.1a1.7 1.7 0 1 1 2.4 2.4l-.1.1a1.7 1.7 0 0 0 1.2 2.9h.2a1.7 1.7 0 0 1 0 3.4h-.2a1.7 1.7 0 0 0-1.2 2.9Z" />
                            </svg>
                            <span>Settings</span>
                        </Link>

                        <Link
                            to="/add-book"
                            className="dashboard-action dashboard-action--add"
                        >
                            <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                aria-hidden="true"
                            >
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            <span>Add Book</span>
                        </Link>
                    </div>
                </header>

                {/* Page heading */}
                <section className="dashboard-heading">
                    <div>
                        <p className="dashboard-heading__eyebrow">
                            YOUR COLLECTION
                        </p>

                        <h1>My Library</h1>

                        <p className="dashboard-heading__description">
                            A home for the ideas, stories and perspectives
                            you collect.
                        </p>
                    </div>
                </section>

                {/* Active filter chips */}
                {hasActiveFilters && (
                    <div className="active-filters">
                        <span className="active-filters__label">
                            FILTERED BY
                        </span>

                        {searchQuery.trim() && (
                            <button
                                type="button"
                                className="active-filter-chip"
                                onClick={() => setSearchQuery('')}
                            >
                                Search: {searchQuery.trim()}
                                <span aria-hidden="true">×</span>
                            </button>
                        )}

                        {selectedStatuses.map(status => {
                            const option = statusOptions.find(
                                item => item.value === status
                            )

                            return (
                                <button
                                    key={status}
                                    type="button"
                                    className="active-filter-chip"
                                    onClick={() => toggleStatus(status)}
                                >
                                    {option?.label || status}
                                    <span aria-hidden="true">×</span>
                                </button>
                            )
                        })}

                        {selectedTags.map(tagId => {
                            const tag = availableTags.find(
                                item => item.id === tagId
                            )

                            if (!tag) return null

                            return (
                                <button
                                    key={tagId}
                                    type="button"
                                    className="active-filter-chip"
                                    onClick={() => toggleTag(tagId)}
                                >
                                    #{tag.name}
                                    <span aria-hidden="true">×</span>
                                </button>
                            )
                        })}

                        <button
                            type="button"
                            className="active-filters__clear"
                            onClick={clearAllFilters}
                        >
                            Clear all
                        </button>

                        <span className="active-filters__hint">
                            Press Esc to clear
                        </span>
                    </div>
                )}

                {/* Results heading and grid card-size control */}
                {!isLoading && !error && (
                    <div className="dashboard-results-heading">
                        <span>
                            Showing <strong>{displayedBooks.length}</strong>
                            {' '}of <strong>{books.length}</strong>
                            {' '}{books.length === 1 ? 'book' : 'books'}
                        </span>

                        {view === 'grid' && displayedBooks.length > 0 && (
                            <div className="dashboard-card-size">
                                <div className="dashboard-card-size__heading">
                                    <label htmlFor="dashboard-card-size">
                                        CARD SIZE
                                    </label>
                                    <output htmlFor="dashboard-card-size">
                                        {cardSize} px
                                    </output>
                                </div>

                                <input
                                    id="dashboard-card-size"
                                    type="range"
                                    min={CARD_SIZE_MIN}
                                    max={CARD_SIZE_MAX}
                                    step={CARD_SIZE_STEP}
                                    value={cardSize}
                                    onChange={handleCardSizeChange}
                                    aria-label="Book card width"
                                    aria-valuetext={`${cardSize} pixels wide`}
                                />

                                <div className="dashboard-card-size__scale" aria-hidden="true">
                                    <span>Compact</span>
                                    <span>Spacious</span>
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Loading / error / empty states */}
                {isLoading && (
                    <div className="dashboard-message">
                        <div className="dashboard-message__spinner" />
                        <p>Opening your library...</p>
                    </div>
                )}

                {error && (
                    <div className="dashboard-message dashboard-message--error" role="alert">
                        <p>{error}</p>
                        <button
                            type="button"
                            className="dashboard-message__retry"
                            onClick={() => window.location.reload()}
                        >
                            Try again
                        </button>
                    </div>
                )}

                {!isLoading && !error && books.length === 0 && (
                    <div className="dashboard-empty">
                        <div className="dashboard-empty__icon">✧</div>
                        <h2>Your library begins here.</h2>
                        <p>
                            Add your first book and start building a
                            collection of your own.
                        </p>
                        <Link to="/add-book" className="dashboard-action dashboard-action--add">
                            <span>＋</span>
                            Add your first book
                        </Link>
                    </div>
                )}

                {!isLoading && !error && books.length > 0 &&
                    displayedBooks.length === 0 && (
                        <div className="dashboard-empty dashboard-empty--filtered">
                            <div className="dashboard-empty__icon">⌕</div>
                            <h2>No books found.</h2>
                            <p>
                                Nothing in your library matches these filters.
                                Try changing your search or clearing the filters.
                            </p>
                            <button
                                type="button"
                                className="dashboard-empty__clear"
                                onClick={clearAllFilters}
                            >
                                Clear all filters
                            </button>
                        </div>
                    )}

                {/* Book collection */}
                {!isLoading && !error && displayedBooks.length > 0 && (
                    view === 'grid' ? (
                        <div
                            className="books-grid"
                            ref={bookGridRef}
                            style={{
                                '--book-card-width': `${cardSize}px`,
                            }}
                            onClickCapture={handleBookGridClickCapture}
                        >
                            {displayedBooks.map(book => (
                                <BookCard key={book.id} book={book} />
                            ))}
                        </div>
                    ) : (
                        <div
                            className="dashboard-list"
                            role="table"
                            aria-label="Books in your library"
                        >
                            <div
                                className="dashboard-list__header"
                                role="row"
                            >
                                <div role="columnheader">Cover</div>
                                <div role="columnheader">Title</div>
                                <div role="columnheader">Author</div>
                                <div role="columnheader">Status</div>
                                <div role="columnheader">Rating</div>
                                <div role="columnheader">Tags</div>
                            </div>

                            {displayedBooks.map(book => (
                                <BookListRow
                                    key={book.id}
                                    book={book}
                                    onTagClick={toggleTag}
                                />
                            ))}
                        </div>
                    )
                )}
            </main>
        </div>
    )
}

export default DashboardPage