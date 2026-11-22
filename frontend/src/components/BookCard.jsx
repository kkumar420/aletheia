import { Link } from 'react-router'

const statusLabels = {
    WANT: 'Want To Read',
    READ: 'Finished',
    READING: 'Reading',
    DNF: 'Did Not Finish',
}

function BookCard({ book }) {
    const title =
        book.title ||
        book.book_title ||
        book.custom_title ||
        'Untitled'

    const ratingValue =
        typeof book.rating === 'number'
            ? book.rating
            : typeof book.rating === 'string' && book.rating.trim() !== ''
                ? Number(book.rating)
                : Number.NaN

    const rating =
        Number.isFinite(ratingValue)
            ? ratingValue.toFixed(1)
            : null

    return (
        <Link to={`/book/${book.id}`} className="book-card">
            <img
                src={book.cover_image || '/images/book-placeholder.png'}
                className="book-cover"
                alt={`Cover of ${title}`}
                loading="lazy"
                decoding="async"
                onError={(event) => {
                    // Prevent a second failed request from causing an error loop.
                    event.currentTarget.onerror = null
                    event.currentTarget.src = '/images/book-placeholder.png'
                }}
            />

            <div className="book-info">
                <div className="book-title">{title}</div>

                <div className="book-author">
                    {book.author || 'Unknown Author'}
                </div>

                <div className="book-status">
                    {statusLabels[book.status] || book.status || 'Unknown Status'}
                </div>

                {rating !== null && (
                    <div className="book-rating" aria-label={`Rating: ${rating} out of 5`}>
                        <span className="book-rating__value">{rating}</span>
                        <span className="book-rating__label"></span>
                    </div>
                )}

                <div className="book-tags">
                    {Array.isArray(book.tags) && book.tags.map((tag) => (
                        <span
                            className="tag-chip"
                            key={tag.id}
                            data-tag-id={tag.id}
                            data-tag={tag.name}
                        >
                            #{tag.name}
                        </span>
                    ))}
                </div>
            </div>
        </Link>
    )
}

export default BookCard