import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import api from '../api/client'

// Extract a useful error message from Django REST Framework responses.
function getErrorMessage(error, fallback) {
    const data = error.response?.data

    if (typeof data?.detail === 'string') return data.detail
    if (typeof data?.error === 'string') return data.error

    function findMessage(value) {
        if (typeof value === 'string' && value.trim()) return value

        if (Array.isArray(value)) {
            for (const item of value) {
                const message = findMessage(item)
                if (message) return message
            }
        } else if (value && typeof value === 'object') {
            for (const item of Object.values(value)) {
                const message = findMessage(item)
                if (message) return message
            }
        }

        return null
    }

    return findMessage(data) || error.message || fallback
}

// Stable identity for results returned across paginated API responses.
function getBookIdentity(book) {
    if (book.key) return `key:${book.key}`
    if (book.isbn) return `isbn:${book.isbn}`

    const title = (book.title || '').trim().toLowerCase()
    const author = Array.isArray(book.author_name)
        ? (book.author_name[0] || '')
        : (book.author_name || '')
    const normalizedAuthor = author.trim().toLowerCase()

    if (!title && !normalizedAuthor) return null

    return `title:${title}|author:${normalizedAuthor}`
}

// Generate cover image fallbacks for search results.
function getCoverSources(book) {
    const sources = []

    if (book.local_cover) {
        const localCover = book.local_cover

        if (localCover.startsWith('http')) {
            sources.push(localCover)
        } else if (localCover.startsWith('/backend/')) {
            sources.push(localCover)
        } else if (localCover.startsWith('/')) {
            sources.push(`/backend${localCover}`)
        } else {
            sources.push(`/backend/${localCover}`)
        }
    }

    if (book.cover_i) {
        sources.push(
            `https://covers.openlibrary.org/b/id/${book.cover_i}-M.jpg?default=false`
        )
    }

    if (book.isbn) {
        sources.push(
            `https://covers.openlibrary.org/b/isbn/${book.isbn}-M.jpg?default=false`
        )
    }

    sources.push('/images/book-placeholder.png')

    return [...new Set(sources)]
}

// Individual search result card.
function SearchResultCard({ book, onAdd, status, resultKey }) {
    const [coverIndex, setCoverIndex] = useState(0)

    const coverSources = getCoverSources(book)
    const title = book.title || 'Unknown Title'
    const author = Array.isArray(book.author_name)
        ? (book.author_name[0] || 'Unknown Author')
        : (book.author_name || 'Unknown Author')

    let buttonText = 'Add to Library'

    if (status === 'adding') buttonText = 'Adding...'
    if (status === 'inLibrary') buttonText = 'In Library'
    if (status === 'error') buttonText = 'Try Again'

    return (
        <article className="add-book-result-card">

            <img
                src={coverSources[coverIndex]}
                alt={`Cover of ${title}`}
                className="add-book-result-cover"
                loading="lazy"
                onError={() => {
                    setCoverIndex(previous =>
                        previous < coverSources.length - 1
                            ? previous + 1
                            : previous
                    )
                }}
            />

            <div className="add-book-result-info">
                <h3 className="add-book-result-title">
                    {title}
                </h3>

                <p className="add-book-result-author">
                    {author}
                </p>

                {book.publisher && (
                    <p className="add-book-result-publisher">
                        {book.publisher}
                    </p>
                )}

                <button
                    type="button"
                    className="btn btn-primary add-book-result-button"
                    disabled={status === 'adding' || status === 'inLibrary'}
                    onClick={() => onAdd(book, resultKey)}
                >
                    {buttonText}
                </button>
            </div>
        </article>
    )
}

function AddBookPage() {
    const navigate = useNavigate()
    const [urlSearchParams] = useSearchParams()

    const initialAuthor = urlSearchParams.get('author') || ''

    // Page mode
    const [mode, setMode] = useState('search')

    // Search controls
    const [advancedOpen, setAdvancedOpen] = useState(false)

    const [searchFields, setSearchFields] = useState({
        query: initialAuthor,
        title: '',
        author: '',
        isbn: '',
        language: '',
    })

    // Search results and pagination
    const [results, setResults] = useState([])
    const [searching, setSearching] = useState(false)
    const [loadingMore, setLoadingMore] = useState(false)
    const [hasSearched, setHasSearched] = useState(false)
    const [hasMore, setHasMore] = useState(false)
    const [currentPage, setCurrentPage] = useState(0)
    const [currentSearch, setCurrentSearch] = useState('')

    const [error, setError] = useState('')

    // Track the state of individual Add to Library buttons.
    const [addStatuses, setAddStatuses] = useState({})

    // Manual entry form
    const [manualTitle, setManualTitle] = useState('')
    const [manualAuthor, setManualAuthor] = useState('')
    const [manualCover, setManualCover] = useState(null)
    const [manualCoverPreview, setManualCoverPreview] = useState('')
    const [manualSaving, setManualSaving] = useState(false)
    const [manualError, setManualError] = useState('')

    const searchRequestIdRef = useRef(0)
    const manualCoverInputRef = useRef(null)

    // Search field updates.
    function handleSearchFieldChange(e) {
        const { name, value } = e.target

        setSearchFields(previous => ({
            ...previous,
            [name]: value,
        }))
        setError('')
    }

    // Fetch one page of OpenLibrary results. Ignore stale responses when a
    // newer search or a clear action has superseded the current request.
    const performSearch = useCallback(async (queryString, page = 1) => {
        const requestId = ++searchRequestIdRef.current

        if (page === 1) {
            setSearching(true)
            setLoadingMore(false)
        } else {
            setLoadingMore(true)
        }

        setError('')

        try {
            const { data } = await api.get(
                `/search-openlibrary/?${queryString}&page=${page}`
            )

            if (requestId !== searchRequestIdRef.current) return

            const newResults = Array.isArray(data)
                ? data.filter(item => item && typeof item === 'object')
                : []

            if (page === 1) {
                setResults(newResults)
            } else {
                setResults(previous => {
                    const seen = new Set(
                        previous.map(getBookIdentity).filter(Boolean)
                    )
                    const additionalResults = newResults.filter(book => {
                        const identity = getBookIdentity(book)
                        if (!identity) return true
                        if (seen.has(identity)) return false
                        seen.add(identity)
                        return true
                    })

                    return [...previous, ...additionalResults]
                })
            }

            setCurrentPage(page)

            // The backend currently returns up to five results per page.
            setHasMore(newResults.length >= 5)
            setHasSearched(true)

        } catch (err) {
            if (requestId !== searchRequestIdRef.current) return

            setError(
                getErrorMessage(
                    err,
                    'Could not connect to Open Library. Please try again.'
                )
            )

            if (page === 1) {
                setResults([])
                setHasMore(false)
                setHasSearched(true)
            }
        } finally {
            if (requestId === searchRequestIdRef.current) {
                setSearching(false)
                setLoadingMore(false)
            }
        }
    }, [])

    // Ignore outstanding responses after leaving this page.
    useEffect(() => {
        return () => {
            searchRequestIdRef.current += 1
        }
    }, [])

    // Automatically search when arriving with an author URL parameter.
    useEffect(() => {
        if (!initialAuthor) return

        const params = new URLSearchParams()
        params.set('q', initialAuthor)

        const queryString = params.toString()

        setSearchFields(previous => ({
            ...previous,
            query: initialAuthor,
        }))
        setCurrentSearch(queryString)
        setCurrentPage(0)
        setResults([])
        setHasMore(false)
        setHasSearched(true)
        setAddStatuses({})

        performSearch(queryString, 1)
    }, [initialAuthor, performSearch])

    // Submit search form.
    async function handleSearch(e) {
        e.preventDefault()

        const params = new URLSearchParams()

        if (advancedOpen) {
            const query = searchFields.query.trim()
            const title = searchFields.title.trim()
            const author = searchFields.author.trim()
            const isbn = searchFields.isbn.trim()
            const language = searchFields.language.trim()

            if (query) params.set('q', query)
            if (title) params.set('title', title)
            if (author) params.set('author', author)
            if (isbn) params.set('isbn', isbn)
            if (language) params.set('language', language)

        } else {
            const query = searchFields.query.trim()

            if (query) params.set('q', query)
        }

        if (params.size === 0) {
            setError('Please enter at least one search parameter.')
            return
        }

        const queryString = params.toString()

        setCurrentSearch(queryString)
        setCurrentPage(0)
        setResults([])
        setHasMore(false)
        setHasSearched(true)
        setAddStatuses({})

        await performSearch(queryString, 1)
    }

    // Load the next page of search results.
    function handleLoadMore() {
        if (!currentSearch || searching || loadingMore) return

        performSearch(currentSearch, currentPage + 1)
    }

    // Clear search results and filters.
    function handleClearSearch() {
        // Prevent a pending request from restoring cleared results.
        searchRequestIdRef.current += 1
        setSearching(false)
        setLoadingMore(false)

        setSearchFields({
            query: '',
            title: '',
            author: '',
            isbn: '',
            language: '',
        })

        setResults([])
        setCurrentSearch('')
        setCurrentPage(0)
        setHasMore(false)
        setHasSearched(false)
        setAddStatuses({})
        setError('')
    }

    // Add a selected OpenLibrary result to the user's library.
    async function handleAddBook(book, resultKey) {
        if (addStatuses[resultKey] === 'adding') return

        setAddStatuses(previous => ({
            ...previous,
            [resultKey]: 'adding',
        }))

        setError('')

        const payload = {
            title: book.title || 'Unknown Title',
            author: Array.isArray(book.author_name)
                ? (book.author_name[0] || '')
                : (book.author_name || ''),
            cover_i: book.cover_i || '',
            isbn: book.isbn || '',
            publisher: book.publisher || '',
        }

        try {
            const { data } = await api.post('/add-book/', payload)

            if (!data?.userbook_id) {
                throw new Error(
                    'The server did not return the new library entry. Please refresh your library.'
                )
            }

            navigate(`/book/${data.userbook_id}`)

        } catch (err) {
            const errorMessage = getErrorMessage(
                err,
                'Could not add this book.'
            )

            if (errorMessage.toLowerCase().includes('already')) {
                setAddStatuses((previous) => ({
                    ...previous,
                    [resultKey]: 'inLibrary',
                }))

                setError('This book is already in your library.')
            } else {
                setAddStatuses((previous) => ({
                    ...previous,
                    [resultKey]: 'error',
                }))

                setError(errorMessage)
            }
        }
    }

    function setManualCoverInputValue() {
        if (manualCoverInputRef.current) {
            manualCoverInputRef.current.value = ''
        }
    }

    // Generate a temporary manual cover preview.
    useEffect(() => {
        if (!manualCover) {
            setManualCoverPreview('')
            return
        }

        const previewUrl = URL.createObjectURL(manualCover)
        setManualCoverPreview(previewUrl)

        return () => {
            URL.revokeObjectURL(previewUrl)
        }
    }, [manualCover])

    // Submit manually entered book.
    async function handleManualAdd(e) {
        e.preventDefault()

        if (manualSaving) return

        const title = manualTitle.trim()
        const author = manualAuthor.trim()

        if (!title) return

        if (manualCover && !manualCover.type.startsWith('image/')) {
            setManualError('Please choose a valid image file for the cover.')
            return
        }

        const formData = new FormData()

        formData.append('title', title)
        formData.append('author', author)

        if (manualCover) {
            formData.append('cover', manualCover)
        }

        try {
            setManualSaving(true)
            setManualError('')

            const { data } = await api.post(
                '/manual-add-book/',
                formData
            )

            if (!data?.userbook_id) {
                throw new Error(
                    'The server did not return the new library entry. Please refresh your library.'
                )
            }

            navigate(`/book/${data.userbook_id}`)

        } catch (err) {
            setManualError(
                getErrorMessage(err, 'Could not add this book.')
            )
        } finally {
            setManualSaving(false)
        }
    }

    return (
        <main className="page-container add-book-page">

            {/* Page heading */}
            <div className="page-header add-book-heading">
                <div>
                    <h1>Add a Book</h1>
                    <p className="text-secondary">
                        Discover books or add one manually to your library.
                    </p>
                </div>

                <Link to="/dashboard" className="back-link">
                    ← Back to Library
                </Link>
            </div>

            {/* Mode switch */}
            <div className="add-book-mode-switch" role="group" aria-label="Add book method">
                <button
                    type="button"
                    className={mode === 'search' ? 'active' : ''}
                    onClick={() => {
                        setMode('search')
                        setManualError('')
                    }}
                    aria-pressed={mode === 'search'}
                >
                    Search Open Library
                </button>

                <button
                    type="button"
                    className={mode === 'manual' ? 'active' : ''}
                    onClick={() => {
                        setMode('manual')
                        setError('')
                    }}
                    aria-pressed={mode === 'manual'}
                >
                    Add Manually
                </button>
            </div>

            {/* Search mode */}
            {mode === 'search' && (
                <section className="add-book-panel">

                    <form onSubmit={handleSearch} aria-label="Search Open Library">

                        <div className="add-book-search-row">
                            <input
                                type="text"
                                name="query"
                                value={searchFields.query}
                                onChange={handleSearchFieldChange}
                                placeholder={
                                    advancedOpen
                                        ? 'General search (optional)...'
                                        : 'Search by title, author, or ISBN...'
                                }
                                required={!advancedOpen}
                                className="add-book-input"
                                aria-label="Search by title, author, or ISBN"
                            />

                            <button
                                type="submit"
                                className="btn btn-primary"
                                disabled={searching || loadingMore}
                            >
                                {searching ? 'Searching...' : 'Search'}
                            </button>
                        </div>

                        <button
                            type="button"
                            className={`add-book-advanced-toggle ${advancedOpen ? 'active' : ''}`}
                            onClick={() => setAdvancedOpen(previous => !previous)}
                            aria-expanded={advancedOpen}
                            aria-controls="add-book-advanced-fields"
                        >
                            {advancedOpen
                                ? '− Hide Advanced Search'
                                : '+ Advanced Search'}
                        </button>

                        {advancedOpen && (
                            <div className="add-book-advanced-grid" id="add-book-advanced-fields">

                                <label>
                                    Title
                                    <input
                                        type="text"
                                        name="title"
                                        value={searchFields.title}
                                        onChange={handleSearchFieldChange}
                                        placeholder="Book title"
                                    />
                                </label>

                                <label>
                                    Author
                                    <input
                                        type="text"
                                        name="author"
                                        value={searchFields.author}
                                        onChange={handleSearchFieldChange}
                                        placeholder="Author name"
                                    />
                                </label>

                                <label>
                                    ISBN
                                    <input
                                        type="text"
                                        name="isbn"
                                        value={searchFields.isbn}
                                        onChange={handleSearchFieldChange}
                                        placeholder="ISBN"
                                    />
                                </label>

                                <label>
                                    Language
                                    <input
                                        type="text"
                                        name="language"
                                        value={searchFields.language}
                                        onChange={handleSearchFieldChange}
                                        placeholder="Language code, e.g. eng"
                                    />
                                </label>

                            </div>
                        )}
                    </form>

                    {/* Search feedback */}
                    {error && (
                        <p className="detail-feedback detail-feedback--error" role="alert">
                            {error}
                        </p>
                    )}

                    {/* Search results heading */}
                    {hasSearched && (
                        <div className="add-book-results-heading">
                            <h2>Search Results</h2>

                            <button
                                type="button"
                                className="add-book-clear-button"
                                onClick={handleClearSearch}
                            >
                                Clear Search
                            </button>
                        </div>
                    )}

                    {/* Loading state */}
                    {searching && (
                        <p className="text-secondary add-book-feedback" role="status" aria-live="polite">
                            Searching Open Library...
                        </p>
                    )}

                    {/* Results */}
                    {results.length > 0 && (
                        <div className="add-book-results-grid" aria-busy={loadingMore}>
                            {results.map((book, index) => {
                                const resultKey = getBookIdentity(book) || `result-${index}`

                                return (
                                    <SearchResultCard
                                        key={resultKey}
                                        book={book}
                                        resultKey={resultKey}
                                        status={addStatuses[resultKey]}
                                        onAdd={handleAddBook}
                                    />
                                )
                            })}
                        </div>
                    )}

                    {/* Empty results */}
                    {hasSearched &&
                        !searching &&
                        results.length === 0 &&
                        !error && (
                            <p className="text-secondary add-book-feedback">
                                No matching books found.
                            </p>
                        )}

                    {/* Load more */}
                    {hasMore && (
                        <div className="add-book-load-more">
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={handleLoadMore}
                                disabled={loadingMore || searching}
                            >
                                {loadingMore
                                    ? 'Loading More...'
                                    : 'Load More Results'}
                            </button>
                        </div>
                    )}

                </section>
            )}

            {/* Manual entry mode */}
            {mode === 'manual' && (
                <section className="add-book-panel">

                    <h2>Manually Add a Book</h2>

                    <p className="text-secondary">
                        Enter the book details yourself.
                    </p>

                    <form
                        className="add-book-manual-form"
                        onSubmit={handleManualAdd}
                    >
                        <label>
                            Book Title

                            <input
                                type="text"
                                value={manualTitle}
                                onChange={(e) => {
                                    setManualTitle(e.target.value)
                                    setManualError('')
                                }}
                                placeholder="Enter book title"
                                required
                                maxLength={255}
                            />
                        </label>

                        <label>
                            Author

                            <input
                                type="text"
                                value={manualAuthor}
                                onChange={(e) => {
                                    setManualAuthor(e.target.value)
                                    setManualError('')
                                }}
                                placeholder="Enter author name"
                                maxLength={255}
                            />
                        </label>

                        <div className="add-book-file-field">
                            <label className="add-book-file-field__label" htmlFor="manual-cover-input">
                                Cover Image <span>(Optional)</span>
                            </label>

                            <div className="add-book-file-picker">
                                <input
                                    ref={manualCoverInputRef}
                                    id="manual-cover-input"
                                    className="add-book-file-picker__input"
                                    type="file"
                                    accept="image/*"
                                    aria-describedby="manual-cover-hint"
                                    onChange={event => {
                                        const file = event.target.files?.[0] || null
                                        event.target.value = ''

                                        if (file && !file.type.startsWith('image/')) {
                                            setManualError('Please choose a valid image file for the cover.')
                                            return
                                        }

                                        setManualCover(file)
                                        setManualError('')
                                    }}
                                />

                                <label
                                    className="add-book-file-picker__button"
                                    htmlFor="manual-cover-input"
                                >
                                    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                                        <path
                                            d="M10 13V3m0 0L6.5 6.5M10 3l3.5 3.5M4 12.5v3A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-3"
                                            stroke="currentColor"
                                            strokeWidth="1.5"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        />
                                    </svg>
                                    {manualCover ? 'Change image' : 'Choose image'}
                                </label>

                                <span
                                    className="add-book-file-picker__name"
                                    title={manualCover?.name || 'No image selected'}
                                    aria-live="polite"
                                >
                                    {manualCover?.name || 'No image selected'}
                                </span>

                                {manualCover && (
                                    <button
                                        type="button"
                                        className="add-book-file-picker__remove"
                                        onClick={() => {
                                            setManualCover(null)
                                            setManualCoverInputValue()
                                        }}
                                        aria-label="Remove selected cover image"
                                    >
                                        Remove
                                    </button>
                                )}
                            </div>

                            <p className="add-book-file-field__hint" id="manual-cover-hint">
                                Add a cover image to personalise this entry.
                            </p>
                        </div>

                        {manualCoverPreview && (
                            <img
                                src={manualCoverPreview}
                                alt="Cover preview"
                                className="add-book-manual-cover-preview"
                            />
                        )}

                        {manualError && (
                            <p className="detail-feedback detail-feedback--error" role="alert">
                                {manualError}
                            </p>
                        )}

                        <button
                            type="submit"
                            className="btn btn-primary"
                            disabled={manualSaving || !manualTitle.trim()}
                        >
                            {manualSaving
                                ? 'Adding...'
                                : 'Add to Library'}
                        </button>
                    </form>

                </section>
            )}

        </main>
    )
}

export default AddBookPage