import { useEffect, useId, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import api from '../api/client'

// --------------------------------------------------
// Constants and helpers
// --------------------------------------------------

const statusOptions = [
    { value: 'WANT', label: 'Want to Read' },
    { value: 'READING', label: 'Currently Reading' },
    { value: 'READ', label: 'Finished' },
    { value: 'DNF', label: 'Did Not Finish' },
]

function getErrorMessage(error, fallback) {
    const data = error.response?.data

    if (typeof data?.detail === 'string') return data.detail
    if (typeof data?.error === 'string') return data.error

    if (data && typeof data === 'object') {
        const firstError = Object.values(data).flat()[0]
        if (typeof firstError === 'string') return firstError
    }

    return fallback
}

function parseDate(value) {
    if (!value) return new Date()

    const [year, month, day] = value.split('-').map(Number)

    if (!year || !month || !day) return new Date()

    const date = new Date(year, month - 1, day)

    // Reject impossible dates instead of allowing JavaScript to roll them
    // into the following month.
    if (
        date.getFullYear() !== year ||
        date.getMonth() !== month - 1 ||
        date.getDate() !== day
    ) {
        return new Date()
    }

    return date
}

function toISODate(date) {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')

    return `${year}-${month}-${day}`
}

function formatDate(value) {
    if (!value) return ''

    return new Intl.DateTimeFormat(undefined, {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
    }).format(parseDate(value))
}

function getFileName(fileUrl) {
    if (!fileUrl) return ''

    try {
        const pathname = new URL(
            fileUrl,
            window.location.origin
        ).pathname

        return decodeURIComponent(pathname.split('/').pop() || 'ebook')
    } catch {
        return fileUrl.split('/').pop() || 'ebook'
    }
}


// --------------------------------------------------
// Custom status dropdown
// --------------------------------------------------

function StatusPicker({ value, onChange }) {
    const [open, setOpen] = useState(false)
    const pickerRef = useRef(null)
    const triggerRef = useRef(null)
    const optionRefs = useRef([])
    const menuId = useId()

    const selectedIndex = Math.max(
        0,
        statusOptions.findIndex(option => option.value === value)
    )
    const selectedOption = statusOptions[selectedIndex]

    useEffect(() => {
        if (!open) return

        optionRefs.current[selectedIndex]?.focus()

        function handleOutsideClick(event) {
            if (!pickerRef.current?.contains(event.target)) {
                setOpen(false)
            }
        }

        document.addEventListener('pointerdown', handleOutsideClick)

        return () => {
            document.removeEventListener('pointerdown', handleOutsideClick)
        }
    }, [open, selectedIndex])

    function handleMenuKeyDown(event) {
        const focusedIndex = optionRefs.current.findIndex(
            option => option === document.activeElement
        )
        const currentIndex = focusedIndex >= 0 ? focusedIndex : selectedIndex
        let nextIndex = currentIndex

        if (event.key === 'ArrowDown') {
            nextIndex = (currentIndex + 1) % statusOptions.length
        } else if (event.key === 'ArrowUp') {
            nextIndex = (currentIndex - 1 + statusOptions.length) % statusOptions.length
        } else if (event.key === 'Home') {
            nextIndex = 0
        } else if (event.key === 'End') {
            nextIndex = statusOptions.length - 1
        } else if (event.key === 'Escape') {
            event.preventDefault()
            setOpen(false)
            triggerRef.current?.focus()
            return
        } else {
            return
        }

        event.preventDefault()
        optionRefs.current[nextIndex]?.focus()
    }

    function selectStatus(nextStatus) {
        onChange(nextStatus)
        setOpen(false)
        triggerRef.current?.focus()
    }

    return (
        <div
            className="detail-status-picker"
            ref={pickerRef}
            onBlur={event => {
                if (!pickerRef.current?.contains(event.relatedTarget)) {
                    setOpen(false)
                }
            }}
        >
            <button
                ref={triggerRef}
                type="button"
                className={`detail-status-picker__trigger ${
                    open ? 'is-open' : ''
                }`}
                onClick={() => setOpen(previous => !previous)}
                aria-haspopup="menu"
                aria-expanded={open}
                aria-controls={menuId}
            >
                <span>
                    <small>READING STATUS</small>
                    <strong>{selectedOption.label}</strong>
                </span>

                <svg viewBox="0 0 20 20" fill="none"
                    stroke="currentColor" strokeWidth="1.8"
                    aria-hidden="true">
                    <path d="m5 7 5 5 5-5" />
                </svg>
            </button>

            {open && (
                <div
                    id={menuId}
                    className="detail-status-picker__menu"
                    role="menu"
                    aria-label="Reading status"
                    onKeyDown={handleMenuKeyDown}
                >
                    {statusOptions.map((option, index) => (
                        <button
                            key={option.value}
                            ref={element => {
                                optionRefs.current[index] = element
                            }}
                            type="button"
                            role="menuitemradio"
                            aria-checked={value === option.value}
                            className={`detail-status-picker__option ${
                                value === option.value ? 'is-selected' : ''
                            }`}
                            onClick={() => selectStatus(option.value)}
                        >
                            <span>{option.label}</span>
                            {value === option.value && <span aria-hidden="true">✓</span>}
                        </button>
                    ))}
                </div>
            )}
        </div>
    )
}


// --------------------------------------------------
// Custom date picker
// --------------------------------------------------

function ThemedDatePicker({ label, value, onChange }) {
    const [open, setOpen] = useState(false)
    const [visibleMonth, setVisibleMonth] = useState(
        () => parseDate(value)
    )
    const pickerRef = useRef(null)
    const triggerRef = useRef(null)
    const calendarId = useId()

    useEffect(() => {
        if (value) setVisibleMonth(parseDate(value))
    }, [value])

    useEffect(() => {
        if (!open) return

        function handleOutsideClick(event) {
            if (!pickerRef.current?.contains(event.target)) {
                setOpen(false)
            }
        }

        function handleEscape(event) {
            if (event.key === 'Escape') {
                setOpen(false)
                triggerRef.current?.focus()
            }
        }

        document.addEventListener('pointerdown', handleOutsideClick)
        document.addEventListener('keydown', handleEscape)

        return () => {
            document.removeEventListener('pointerdown', handleOutsideClick)
            document.removeEventListener('keydown', handleEscape)
        }
    }, [open])

    const year = visibleMonth.getFullYear()
    const month = visibleMonth.getMonth()
    const firstDay = new Date(year, month, 1).getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()

    const days = [
        ...Array(firstDay).fill(null),
        ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
    ]

    while (days.length % 7 !== 0) {
        days.push(null)
    }

    const monthLabel = new Intl.DateTimeFormat(undefined, {
        month: 'long',
        year: 'numeric',
    }).format(visibleMonth)

    const selectedDate = value ? parseDate(value) : null
    const today = new Date()

    function changeMonth(offset) {
        setVisibleMonth(current =>
            new Date(current.getFullYear(), current.getMonth() + offset, 1)
        )
    }

    function closePicker() {
        setOpen(false)
        triggerRef.current?.focus()
    }

    function selectDay(day) {
        onChange(toISODate(new Date(year, month, day)))
        closePicker()
    }

    function isToday(day) {
        return (
            day === today.getDate() &&
            month === today.getMonth() &&
            year === today.getFullYear()
        )
    }

    return (
        <div
            className="themed-date-picker"
            ref={pickerRef}
            onBlur={event => {
                if (!pickerRef.current?.contains(event.relatedTarget)) {
                    setOpen(false)
                }
            }}
        >
            <span className="detail-field__label">{label}</span>

            <button
                ref={triggerRef}
                type="button"
                className={`themed-date-picker__trigger ${
                    open ? 'is-open' : ''
                }`}
                onClick={() => setOpen(previous => !previous)}
                aria-label={`${label}: ${value ? formatDate(value) : 'Choose a date'}`}
                aria-haspopup="dialog"
                aria-expanded={open}
                aria-controls={calendarId}
            >
                <span className={value ? '' : 'is-placeholder'}>
                    {value ? formatDate(value) : 'Choose a date'}
                </span>

                <svg viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="1.7"
                    strokeLinecap="round" strokeLinejoin="round"
                    aria-hidden="true">
                    <rect x="3" y="5" width="18" height="16" rx="2" />
                    <path d="M16 3v4M8 3v4M3 10h18" />
                </svg>
            </button>

            {open && (
                <div
                    id={calendarId}
                    className="themed-calendar"
                    role="dialog"
                    aria-label={`${label} calendar`}
                >
                    <div className="themed-calendar__header">
                        <button type="button"
                            onClick={() => changeMonth(-1)}
                            aria-label="Previous month">
                            ‹
                        </button>

                        <strong aria-live="polite">{monthLabel}</strong>

                        <button type="button"
                            onClick={() => changeMonth(1)}
                            aria-label="Next month">
                            ›
                        </button>
                    </div>

                    <div className="themed-calendar__grid">
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(
                            (day, index) => (
                                <span
                                    key={`${day}-${index}`}
                                    className="themed-calendar__weekday"
                                    aria-hidden="true"
                                >
                                    {day}
                                </span>
                            )
                        )}

                        {days.map((day, index) => {
                            if (!day) {
                                return (
                                    <span
                                        key={`empty-${index}`}
                                        className="themed-calendar__empty"
                                        aria-hidden="true"
                                    />
                                )
                            }

                            const isSelected =
                                selectedDate &&
                                selectedDate.getFullYear() === year &&
                                selectedDate.getMonth() === month &&
                                selectedDate.getDate() === day

                            const dateValue = toISODate(
                                new Date(year, month, day)
                            )

                            return (
                                <button
                                    key={day}
                                    type="button"
                                    className={[
                                        'themed-calendar__day',
                                        isSelected ? 'is-selected' : '',
                                        isToday(day) ? 'is-today' : '',
                                    ].filter(Boolean).join(' ')}
                                    onClick={() => selectDay(day)}
                                    aria-label={formatDate(dateValue)}
                                    aria-pressed={Boolean(isSelected)}
                                >
                                    {day}
                                </button>
                            )
                        })}
                    </div>

                    <div className="themed-calendar__footer">
                        <button
                            type="button"
                            onClick={() => {
                                const now = new Date()
                                onChange(toISODate(now))
                                setVisibleMonth(now)
                                closePicker()
                            }}
                        >
                            Today
                        </button>

                        {value && (
                            <button
                                type="button"
                                onClick={() => {
                                    onChange('')
                                    closePicker()
                                }}
                            >
                                Clear date
                            </button>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}


// ==================================================
// BOOK DETAILS PAGE
// ==================================================

function BookDetailsPage() {
    const { id } = useParams()
    const navigate = useNavigate()

    const [book, setBook] = useState(null)
    const [loading, setLoading] = useState(true)
    const [pageError, setPageError] = useState('')

    const [notification, setNotification] = useState(null)

    const [form, setForm] = useState({
        status: 'WANT',
        rating: '',
        start_date: '',
        finish_date: '',
        notes: '',
    })

    const [editingDetails, setEditingDetails] = useState(false)
    const [detailsForm, setDetailsForm] = useState({
        custom_title: '',
        custom_author: '',
    })

    const [coverFile, setCoverFile] = useState(null)
    const [coverPreview, setCoverPreview] = useState('')

    const [tagInput, setTagInput] = useState('')
    const [ebookFile, setEbookFile] = useState(null)

    const [saving, setSaving] = useState(false)
    const [detailsSaving, setDetailsSaving] = useState(false)
    const [tagSaving, setTagSaving] = useState(false)
    const [ebookUploading, setEbookUploading] = useState(false)
    const [deleting, setDeleting] = useState(false)

    const ebookInputRef = useRef(null)

    // --------------------------------------------------
    // Temporary notifications
    // --------------------------------------------------

    function showNotification(type, text) {
        setNotification({
            type,
            text,
            id: Date.now(),
        })
    }

    useEffect(() => {
        if (!notification) return

        const duration = notification.type === 'error' ? 4500 : 2800

        const timer = window.setTimeout(() => {
            setNotification(null)
        }, duration)

        return () => window.clearTimeout(timer)
    }, [notification])

    // --------------------------------------------------
    // Fetch book
    // --------------------------------------------------

    useEffect(() => {
        let cancelled = false

        async function loadBook() {
            try {
                setLoading(true)
                setPageError('')

                const { data } = await api.get(`/userbooks/${id}/`)

                if (cancelled) return

                setBook(data)

                setDetailsForm({
                    custom_title: data.custom_title || '',
                    custom_author: data.custom_author || '',
                })

                setForm({
                    status: data.status || 'WANT',
                    rating: data.rating ?? '',
                    start_date: data.start_date || '',
                    finish_date: data.finish_date || '',
                    notes: data.notes || '',
                })

            } catch (err) {
                if (!cancelled) {
                    setPageError(
                        err.response?.data?.detail ||
                        'Could not load this book.'
                    )
                }
            } finally {
                if (!cancelled) setLoading(false)
            }
        }

        loadBook()

        return () => {
            cancelled = true
        }
    }, [id])

    // --------------------------------------------------
    // Cover preview
    // --------------------------------------------------

    useEffect(() => {
        if (!coverFile) {
            setCoverPreview('')
            return
        }

        const previewUrl = URL.createObjectURL(coverFile)
        setCoverPreview(previewUrl)

        return () => URL.revokeObjectURL(previewUrl)
    }, [coverFile])


    // Closing the details editor discards any unsaved draft changes.
    function closeDetailsEditor() {
        setDetailsForm({
            custom_title: book?.custom_title || '',
            custom_author: book?.custom_author || '',
        })
        setCoverFile(null)
        setEditingDetails(false)
    }

    // Escape behaves like closing the editor explicitly.
    useEffect(() => {
        if (!editingDetails || detailsSaving) return

        function handleEscape(event) {
            if (event.key !== 'Escape') return

            setDetailsForm({
                custom_title: book?.custom_title || '',
                custom_author: book?.custom_author || '',
            })
            setCoverFile(null)
            setEditingDetails(false)
        }

        window.addEventListener('keydown', handleEscape)

        return () => {
            window.removeEventListener('keydown', handleEscape)
        }
    }, [editingDetails, detailsSaving, book])

    // --------------------------------------------------
    // Change handlers
    // --------------------------------------------------

    function handleReadingChange(name, value) {
        setForm(previous => ({
            ...previous,
            [name]: value,
        }))
    }

    function handleDetailsChange(event) {
        const { name, value } = event.target

        setDetailsForm(previous => ({
            ...previous,
            [name]: value,
        }))
    }

    // --------------------------------------------------
    // Save reading journey
    // --------------------------------------------------

    async function handleSaveReading(event) {
        event.preventDefault()

        const rating = form.rating === '' ? null : Number(form.rating)

        if (rating !== null && (!Number.isFinite(rating) || rating < 0 || rating > 5)) {
            showNotification('error', 'Rating must be between 0 and 5.')
            return
        }

        if (
            form.start_date &&
            form.finish_date &&
            form.finish_date < form.start_date
        ) {
            showNotification(
                'error',
                'Finished reading date cannot be earlier than the start date.'
            )
            return
        }

        try {
            setSaving(true)
            setNotification(null)

            const payload = {
                status: form.status,
                rating,
                start_date: form.start_date || null,
                finish_date: form.finish_date || null,
                notes: form.notes,
            }

            const { data } = await api.patch(
                `/userbooks/${id}/`,
                payload
            )

            setBook(data)
            showNotification('success', 'Reading journey saved.')

        } catch (err) {
            showNotification(
                'error',
                getErrorMessage(err, 'Could not save your reading details.')
            )
        } finally {
            setSaving(false)
        }
    }

    // --------------------------------------------------
    // Save bibliographic details
    // --------------------------------------------------

    async function handleSaveDetails(event) {
        event.preventDefault()

        const formData = new FormData()

        formData.append('custom_title', detailsForm.custom_title.trim())
        formData.append('custom_author', detailsForm.custom_author.trim())

        if (coverFile) {
            formData.append('custom_cover', coverFile)
        }

        try {
            setDetailsSaving(true)
            setNotification(null)

            const { data } = await api.patch(
                `/userbooks/${id}/`,
                formData
            )

            setBook(data)

            setDetailsForm({
                custom_title: data.custom_title || '',
                custom_author: data.custom_author || '',
            })

            setCoverFile(null)
            setEditingDetails(false)

            showNotification('success', 'Book details updated.')

        } catch (err) {
            showNotification(
                'error',
                getErrorMessage(err, 'Could not save book details.')
            )
        } finally {
            setDetailsSaving(false)
        }
    }

    // --------------------------------------------------
    // Tags
    // --------------------------------------------------

    async function saveTags(tagNames) {
        try {
            setTagSaving(true)
            setNotification(null)

            const { data } = await api.patch(
                `/userbooks/${id}/`,
                { tag_names: tagNames }
            )

            setBook(data)
            showNotification('success', 'Tags updated.')

            return true

        } catch (err) {
            showNotification(
                'error',
                getErrorMessage(err, 'Could not update tags.')
            )

            return false

        } finally {
            setTagSaving(false)
        }
    }

    async function handleAddTag(event) {
        event.preventDefault()

        const newTag = tagInput.trim().toLowerCase()

        if (!newTag) return

        const existingTags = (book.tags || []).map(
            tag => tag.name.toLowerCase()
        )

        if (existingTags.includes(newTag)) {
            showNotification('error', 'This tag is already attached.')
            return
        }

        const success = await saveTags([...existingTags, newTag])

        if (success) setTagInput('')
    }

    async function handleRemoveTag(tagName) {
        const remainingTags = (book.tags || [])
            .map(tag => tag.name)
            .filter(name => name !== tagName)

        await saveTags(remainingTags)
    }

    // --------------------------------------------------
    // E-book upload
    // --------------------------------------------------

    async function handleEbookUpload() {
        if (!ebookFile) return

        const formData = new FormData()
        formData.append('ebook_file', ebookFile)

        try {
            setEbookUploading(true)
            setNotification(null)

            const { data } = await api.patch(
                `/userbooks/${id}/`,
                formData
            )

            setBook(data)
            setEbookFile(null)

            if (ebookInputRef.current) {
                ebookInputRef.current.value = ''
            }

            showNotification('success', 'E-book uploaded successfully.')

        } catch (err) {
            showNotification(
                'error',
                getErrorMessage(err, 'Could not upload your e-book.')
            )
        } finally {
            setEbookUploading(false)
        }
    }

    // --------------------------------------------------
    // Delete book
    // --------------------------------------------------

    async function handleDeleteBook() {
        const confirmed = window.confirm(
            'Remove this book from your library? This cannot be undone.'
        )

        if (!confirmed) return

        try {
            setDeleting(true)

            await api.delete(`/userbooks/${id}/`)

            navigate('/dashboard', { replace: true })

        } catch (err) {
            showNotification(
                'error',
                getErrorMessage(err, 'Could not remove this book.')
            )

            setDeleting(false)
        }
    }

    // --------------------------------------------------
    // Loading / error states
    // --------------------------------------------------

    if (loading) {
        return (
            <main className="book-details-page">
                <div className="book-details-loading">
                    <span className="book-details-loading__spinner" />
                    <p>Loading book details...</p>
                </div>
            </main>
        )
    }

    if (pageError || !book) {
        return (
            <main className="book-details-page">
                <Link to="/dashboard" className="back-link">
                    ← Back to Library
                </Link>

                <p className="book-details-page__error">
                    {pageError || 'Book not found.'}
                </p>
            </main>
        )
    }

    const title = book.book_title?.trim() || 'Untitled'
    const author = book.author?.trim() || 'Unknown Author'
    const ebookUrl = book.ebook_file || ''
    const ebookName = getFileName(ebookUrl)

    const selectedStatus =
        statusOptions.find(option => option.value === form.status)

    // ==================================================
    // Render
    // ==================================================

    return (
        <main className="book-details-page">

            <header className="book-details-topbar">
                <Link to="/dashboard" className="back-link">
                    <span aria-hidden="true">←</span>
                    Back to Library
                </Link>

                <span className="book-details-topbar__context">
                    PERSONAL LIBRARY
                </span>
            </header>

            <div className="book-info-layout book-details-layout">

                {/* ======================================
                    LEFT COLUMN — THE BOOK
                ====================================== */}

                <aside className="book-info-sidebar book-metadata-column">

                    {/* Cover */}
                    <div className="book-cover-frame">
                        <img
                            src={
                                coverPreview ||
                                book.cover_image ||
                                '/images/book-placeholder.png'
                            }
                            alt={`Cover of ${title}`}
                            className="detail-cover-img"
                        />
                    </div>

                    {/* Bibliographic details */}
                    <section className="book-metadata">
                        <p className="book-metadata__eyebrow">
                            BIBLIOGRAPHIC DETAILS
                        </p>

                        <h1 className="detail-title">{title}</h1>

                        <p className="detail-author">{author}</p>

                        <button
                            type="button"
                            className="metadata-edit-toggle"
                            onClick={() => {
                                if (detailsSaving) return

                                if (editingDetails) {
                                    closeDetailsEditor()
                                } else {
                                    setEditingDetails(true)
                                }
                            }}
                            aria-expanded={editingDetails}
                            disabled={detailsSaving}
                        >
                            <svg
                                viewBox="0 0 20 20"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                            >
                                <path d="m13.5 3.5 3 3M4 16l3.5-.7L16 6.8a2.12 2.12 0 0 0-3-3l-8.5 8.5L4 16Z" />
                            </svg>

                            {editingDetails ? 'Close editor' : 'Edit details'}
                        </button>
                    </section>

                    {/* Edit form */}
                    {editingDetails && (
                        <form
                            className="metadata-edit-form"
                            onSubmit={handleSaveDetails}
                        >
                            <div className="detail-field">
                                <label htmlFor="custom-title">
                                    Custom title
                                </label>

                                <input
                                    id="custom-title"
                                    className="detail-control"
                                    type="text"
                                    name="custom_title"
                                    value={detailsForm.custom_title}
                                    onChange={handleDetailsChange}
                                    placeholder="Use original title"
                                    disabled={detailsSaving}
                                />
                            </div>

                            <div className="detail-field">
                                <label htmlFor="custom-author">
                                    Custom author
                                </label>

                                <input
                                    id="custom-author"
                                    className="detail-control"
                                    type="text"
                                    name="custom_author"
                                    value={detailsForm.custom_author}
                                    onChange={handleDetailsChange}
                                    placeholder="Use original author"
                                    disabled={detailsSaving}
                                />
                            </div>

                            <div className="detail-field">
                                <label htmlFor="custom-cover">
                                    Custom cover
                                </label>

                                <label
                                    htmlFor="custom-cover"
                                    className="detail-file-picker"
                                >
                                    <span>Choose image</span>
                                    <small>
                                        {coverFile?.name || 'JPG, PNG or WebP'}
                                    </small>
                                </label>

                                <input
                                    id="custom-cover"
                                    className="detail-file-input"
                                    type="file"
                                    accept="image/*"
                                    disabled={detailsSaving}
                                    onChange={event => {
                                        setCoverFile(
                                            event.target.files?.[0] || null
                                        )
                                    }}
                                />

                            </div>

                            <button
                                type="submit"
                                className="btn btn-primary detail-save-button"
                                disabled={detailsSaving}
                            >
                                {detailsSaving ? 'Saving...' : 'Save details'}
                            </button>
                        </form>
                    )}

                    {/* Compact book tools */}
                    <section className="book-sidebar-tools">

                        {/* Tags */}
                        <div className="book-sidebar-tool">
                            <div className="book-sidebar-tool__heading">
                                <h2>Tags</h2>
                                <span>{book.tags?.length || 0}</span>
                            </div>

                            <div className="detail-tags">
                                {book.tags?.length > 0 ? (
                                    book.tags.map(tag => (
                                        <span
                                            className="detail-tag"
                                            key={tag.id}
                                        >
                                            <span>#{tag.name}</span>

                                            <button
                                                type="button"
                                                onClick={() => {
                                                    handleRemoveTag(tag.name)
                                                }}
                                                disabled={tagSaving}
                                                aria-label={`Remove ${tag.name} tag`}
                                                title={`Remove ${tag.name}`}
                                            >
                                                ×
                                            </button>
                                        </span>
                                    ))
                                ) : (
                                    <p className="book-sidebar-tool__empty">
                                        No tags yet.
                                    </p>
                                )}
                            </div>

                            <form
                                className="compact-tag-form"
                                onSubmit={handleAddTag}
                            >
                                <input
                                    className="detail-control"
                                    type="text"
                                    value={tagInput}
                                    onChange={event => {
                                        setTagInput(event.target.value)
                                    }}
                                    placeholder="Add a tag..."
                                    aria-label="New tag name"
                                    maxLength={100}
                                    disabled={tagSaving}
                                />

                                <button
                                    type="submit"
                                    disabled={tagSaving || !tagInput.trim()}
                                    aria-label="Add tag"
                                    title="Add tag"
                                >
                                    {tagSaving ? '…' : '+'}
                                </button>
                            </form>
                        </div>

                        <div className="book-sidebar-tool__divider" />

                        {/* E-book */}
                        <div className="book-sidebar-tool">
                            <div className="book-sidebar-tool__heading">
                                <h2>E-book</h2>
                            </div>

                            {ebookUrl ? (
                                <div className="compact-ebook">
                                    <div className="compact-ebook__icon">
                                        FILE
                                    </div>

                                    <div className="compact-ebook__info">
                                        <strong title={ebookName}>
                                            {ebookName}
                                        </strong>
                                        <a
                                            href={ebookUrl}
                                            target="_blank"
                                            rel="noreferrer"
                                            download
                                        >
                                            Download file
                                        </a>
                                    </div>
                                </div>
                            ) : (
                                <p className="book-sidebar-tool__empty">
                                    No e-book attached.
                                </p>
                            )}

                            <input
                                ref={ebookInputRef}
                                id="ebook-upload-input"
                                className="detail-file-input"
                                type="file"
                                disabled={ebookUploading}
                                onChange={event => {
                                    setEbookFile(
                                        event.target.files?.[0] || null
                                    )
                                }}
                            />

                            <div className="compact-ebook-upload">
                                <button
                                    type="button"
                                    className="compact-ebook-upload__choose"
                                    disabled={ebookUploading}
                                    onClick={() => {
                                        ebookInputRef.current?.click()
                                    }}
                                >
                                    {ebookFile ? 'Change file' : '＋ Choose file'}
                                </button>

                                {ebookFile && (
                                    <>
                                        <span
                                            className="compact-ebook-upload__name"
                                            title={ebookFile.name}
                                        >
                                            {ebookFile.name}
                                        </span>

                                        <button
                                            type="button"
                                            className="compact-ebook-upload__submit"
                                            onClick={handleEbookUpload}
                                            disabled={ebookUploading}
                                        >
                                            {ebookUploading ? 'Uploading...' : 'Upload'}
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>
                    </section>

                    {/* Prominent delete action */}
                    <button
                        type="button"
                        className="book-delete-button"
                        onClick={handleDeleteBook}
                        disabled={deleting}
                    >
                        <svg viewBox="0 0 20 20" fill="none"
                            stroke="currentColor" strokeWidth="1.6"
                            strokeLinecap="round" strokeLinejoin="round"
                            aria-hidden="true">
                            <path d="M3.5 5.5h13M8 5.5V3.7h4v1.8m-6.5 0 .7 11h7.6l.7-11M8.3 8.5v5m3.4-5v5" />
                        </svg>

                        {deleting ? 'Removing book...' : 'Remove book from library'}
                    </button>
                </aside>


                {/* ======================================
                    RIGHT COLUMN — READING JOURNAL ONLY
                ====================================== */}

                <section className="book-details-content">
                    <form
                        className="reading-journey-card"
                        onSubmit={handleSaveReading}
                    >
                        <header className="reading-journey-header">
                            <div>
                                <p className="reading-journey-eyebrow">
                                    YOUR PERSONAL RECORD
                                </p>

                                <h2>Reading Journey</h2>

                                <p className="reading-journey-description">
                                    Track your progress, keep a reading timeline,
                                    and collect your thoughts along the way.
                                </p>
                            </div>

                            <span className="reading-journey-status">
                                {selectedStatus?.label || 'Want to Read'}
                            </span>
                        </header>

                        {/* Reading status */}
                        <section className="reading-status-section">
                            <div className="reading-section-heading">
                                <span className="reading-section-number">01</span>
                                <div>
                                    <h3>Where are you with this book?</h3>
                                    <p>Choose your current reading status.</p>
                                </div>
                            </div>

                            <StatusPicker
                                value={form.status}
                                onChange={value => {
                                    handleReadingChange('status', value)
                                }}
                            />
                        </section>

                        <div className="reading-journey-divider" />

                        {/* Rating and dates */}
                        <section className="reading-history-section">
                            <div className="reading-section-heading">
                                <span className="reading-section-number">02</span>
                                <div>
                                    <h3>Reading history</h3>
                                    <p>Record when you read and how you felt about it.</p>
                                </div>
                            </div>

                            <div className="reading-history-grid">

                                <label className="detail-field">
                                    <span>Rating</span>

                                    <div className="detail-rating-wrap">
                                        <input
                                            className="detail-control"
                                            type="number"
                                            name="rating"
                                            min="0"
                                            max="5"
                                            step="0.5"
                                            value={form.rating}
                                            onChange={event => {
                                                handleReadingChange(
                                                    'rating',
                                                    event.target.value
                                                )
                                            }}
                                            placeholder="0.0"
                                        />

                                        <span className="detail-rating-wrap__suffix">
                                            / 5
                                        </span>
                                    </div>
                                </label>

                                <div className="detail-field">
                                    <ThemedDatePicker
                                        label="Started reading"
                                        value={form.start_date}
                                        onChange={value => {
                                            handleReadingChange(
                                                'start_date',
                                                value
                                            )
                                        }}
                                    />
                                </div>

                                <div className="detail-field">
                                    <ThemedDatePicker
                                        label="Finished reading"
                                        value={form.finish_date}
                                        onChange={value => {
                                            handleReadingChange(
                                                'finish_date',
                                                value
                                            )
                                        }}
                                    />
                                </div>
                            </div>
                        </section>

                        <div className="reading-journey-divider" />

                        {/* Notes */}
                        <section className="reading-notes-section">
                            <div className="reading-section-heading">
                                <span className="reading-section-number">03</span>
                                <div>
                                    <h3>Personal notes</h3>
                                    <p>
                                        Quotes, reflections, ideas or anything
                                        worth remembering.
                                    </p>
                                </div>
                            </div>

                            <textarea
                                className="detail-control detail-notes"
                                name="notes"
                                rows="10"
                                value={form.notes}
                                onChange={event => {
                                    handleReadingChange(
                                        'notes',
                                        event.target.value
                                    )
                                }}
                                placeholder="What did this book make you think about? What stood out? Write something you might want to revisit later..."
                            />
                        </section>

                        <footer className="reading-journey-footer">
                            <p>Your changes are saved when you click below.</p>

                            <button
                                type="submit"
                                className="reading-save-button"
                                disabled={saving}
                            >
                                {saving ? 'Saving changes...' : 'Save reading journey'}

                                {!saving && (
                                    <svg viewBox="0 0 20 20"
                                        fill="none" stroke="currentColor"
                                        strokeWidth="1.8"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true">
                                        <path d="M4 10h12m-5-5 5 5-5 5" />
                                    </svg>
                                )}
                            </button>
                        </footer>
                    </form>
                </section>
            </div>

            {/* Temporary notification */}
            {notification && (
                <div
                    key={notification.id}
                    className={`detail-toast detail-toast--${notification.type}`}
                    role={notification.type === 'error' ? 'alert' : 'status'}
                >
                    <span className="detail-toast__icon">
                        {notification.type === 'success' ? '✓' : '!'}
                    </span>

                    <span>{notification.text}</span>

                    <button
                        type="button"
                        onClick={() => setNotification(null)}
                        aria-label="Dismiss notification"
                    >
                        ×
                    </button>
                </div>
            )}
        </main>
    )
}

export default BookDetailsPage