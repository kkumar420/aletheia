import { useEffect, useMemo, useState } from 'react'
import api from '../api/client'
import BookCard from '../components/BookCard'

const statusOptions = [
    { value: 'ALL', label: 'All Books' },
    { value: 'WANT', label: 'Want To Read' },
    { value: 'READING', label: 'Reading' },
    { value: 'READ', label: 'Finished' },
    { value: 'DNF', label: 'Did Not Finish' },
]

function DashboardPage() {
    const [books, setBooks] = useState([])
    const [isLoading, setIsLoading] = useState(true)
    const [error, setError] = useState('')

    // Dashboard filters
    const [searchQuery, setSearchQuery] = useState('')
    const [selectedStatuses, setSelectedStatuses] = useState([])
    const [selectedTags, setSelectedTags] = useState([])

    // Sorting preferences
    const [sortProperty, setSortProperty] = useState(
        () => localStorage.getItem('dashboardSortProp') || 'date_added'
    )

    const [sortDirection, setSortDirection] = useState(
        () => localStorage.getItem('dashboardSortDir') || 'desc'
    )

    // Extract unique tags from all books
    const availableTags = useMemo(() => {
        const tags = new Map()

        books.forEach((book) => {
            book.tags?.forEach((tag) => {
                tags.set(tag.id, tag)
            })
        })

        return [...tags.values()].sort((a, b) =>
            a.name.localeCompare(b.name)
        )
    }, [books])

    // Fetch books from Django
    useEffect(() => {
        let cancelled = false

        async function loadBooks() {
            try {
                const response = await api.get('/userbooks/')

                if (!cancelled) {
                    setBooks(response.data)
                }
            } catch (error) {
                if (!cancelled) {
                    setError(
                        error.response?.data?.detail ||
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

    // Handle status filter selection
    function toggleStatus(status) {
        if (status === 'ALL') {
            setSelectedStatuses([])
            return
        }

        setSelectedStatuses((current) =>
            current.includes(status)
                ? current.filter((item) => item !== status)
                : [...current, status]
        )
    }

    // Handle tag filter selection
    function toggleTag(tagId) {
        setSelectedTags((current) =>
            current.includes(tagId)
                ? current.filter((id) => id !== tagId)
                : [...current, tagId]
        )
    }

    // Update sorting preference
    function handleSortChange(event) {
        const property = event.target.value

        setSortProperty(property)
        localStorage.setItem('dashboardSortProp', property)
    }

    function toggleSortDirection() {
        const direction = sortDirection === 'asc' ? 'desc' : 'asc'

        setSortDirection(direction)
        localStorage.setItem('dashboardSortDir', direction)
    }

    // Filter and sort books
    const displayedBooks = useMemo(() => {
        const query = searchQuery.toLowerCase().trim()

        const result = books.filter((book) => {
            const matchesStatus =
                selectedStatuses.length === 0 ||
                selectedStatuses.includes(book.status)

            const matchesSearch =
                (book.title || '').toLowerCase().includes(query) ||
                (book.author || '').toLowerCase().includes(query)

            // A book must contain every selected tag
            const matchesTags =
                selectedTags.length === 0 ||
                selectedTags.every((tagId) =>
                    book.tags?.some((tag) => tag.id === tagId)
                )

            return matchesStatus && matchesSearch && matchesTags
        })

        result.sort((a, b) => {
            let valueA
            let valueB

            switch (sortProperty) {
                case 'title':
                    valueA = (a.title || '').toLowerCase()
                    valueB = (b.title || '').toLowerCase()
                    break

                case 'rating':
                    valueA = Number(a.rating) || 0
                    valueB = Number(b.rating) || 0
                    break

                case 'start_date':
                    valueA = a.start_date
                        ? new Date(a.start_date).getTime()
                        : 0
                    valueB = b.start_date
                        ? new Date(b.start_date).getTime()
                        : 0
                    break

                case 'finish_date':
                    valueA = a.finish_date
                        ? new Date(a.finish_date).getTime()
                        : 0
                    valueB = b.finish_date
                        ? new Date(b.finish_date).getTime()
                        : 0
                    break

                case 'date_added':
                default:
                    valueA = a.added_at
                        ? new Date(a.added_at).getTime()
                        : 0
                    valueB = b.added_at
                        ? new Date(b.added_at).getTime()
                        : 0
            }

            if (valueA < valueB) {
                return sortDirection === 'asc' ? -1 : 1
            }

            if (valueA > valueB) {
                return sortDirection === 'asc' ? 1 : -1
            }

            return 0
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
        <div className="dashboard">

            {/* Sidebar */}
            <aside className="sidebar">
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
                    <h2 className="sidebar__heading">My Library</h2>

                    <ul className="status-links">
                        {statusOptions.map((option) => {
                            const isActive =
                                option.value === 'ALL'
                                    ? selectedStatuses.length === 0
                                    : selectedStatuses.includes(option.value)

                            return (
                                <li key={option.value}>
                                    <button
                                        type="button"
                                        className={`status-item ${isActive ? 'active' : ''}`}
                                        aria-pressed={isActive}
                                        style={{
                                            width: '100%',
                                            textAlign: 'left',
                                            border: 'none',
                                            background: isActive
                                                ? 'rgba(195, 139, 89, 0.15)'
                                                : 'transparent',
                                        }}
                                        onClick={() => toggleStatus(option.value)}
                                    >
                                        {option.label}
                                    </button>
                                </li>
                            )
                        })}
                    </ul>
                </section>

                {/* Tag filters */}
                <section className="sidebar__section">
                    <div className="sidebar__heading-row">
                        <h2 className="sidebar__heading">Tags</h2>

                        {selectedTags.length > 0 && (
                            <button
                                type="button"
                                className="sidebar__clear-btn is-visible"
                                onClick={() => setSelectedTags([])}
                            >
                                Clear
                            </button>
                        )}
                    </div>

                    <div className="tag-flex-wrap">
                        {availableTags.map((tag) => {
                            const isActive = selectedTags.includes(tag.id)

                            return (
                                <button
                                    key={tag.id}
                                    type="button"
                                    className={`shelf-toggle ${isActive ? 'active' : ''}`}
                                    aria-pressed={isActive}
                                    onClick={() => toggleTag(tag.id)}
                                >
                                    #{tag.name}
                                </button>
                            )
                        })}
                    </div>
                </section>
            </aside>

            {/* Main content */}
            <main className="dashboard__main">
                <div className="topbar">

                    {/* Search */}
                    <div className="topbar__search">
                        <input
                            type="search"
                            className="input"
                            placeholder="Search by title or author..."
                            value={searchQuery}
                            onChange={(event) =>
                                setSearchQuery(event.target.value)
                            }
                        />
                    </div>

                    {/* Sorting */}
                    <div className="topbar__actions">
                        <select
                            className="input topbar__sort-select"
                            value={sortProperty}
                            onChange={handleSortChange}
                        >
                            <option value="date_added">Date Added</option>
                            <option value="title">Title</option>
                            <option value="rating">Rating</option>
                            <option value="start_date">Start Date</option>
                            <option value="finish_date">Finish Date</option>
                        </select>

                        <button
                            type="button"
                            className="btn btn-secondary topbar__direction"
                            onClick={toggleSortDirection}
                            title="Change sort direction"
                            aria-label={`Sort ${sortDirection === 'asc' ? 'descending' : 'ascending'}`}
                        >
                            {sortDirection === 'asc' ? '↑' : '↓'}
                        </button>
                    </div>
                </div>

                <h1>My Library</h1>

                {!isLoading && !error && (
                    <p className="text-secondary">
                        Showing {displayedBooks.length} of {books.length} books
                    </p>
                )}

                {isLoading && <p>Loading your library...</p>}

                {error && <p role="alert">{error}</p>}

                {!isLoading && !error && books.length === 0 && (
                    <p className="text-secondary">
                        Your library is empty. Start by adding a book!
                    </p>
                )}

                {!isLoading && !error && books.length > 0 &&
                    displayedBooks.length === 0 && (
                        <p className="text-secondary">
                            No books match your search or filters.
                        </p>
                    )}

                {!isLoading && !error && displayedBooks.length > 0 && (
                    <div className="books-grid">
                        {displayedBooks.map((book) => (
                            <BookCard key={book.id} book={book} />
                        ))}
                    </div>
                )}
            </main>
        </div>
    )
}

export default DashboardPage