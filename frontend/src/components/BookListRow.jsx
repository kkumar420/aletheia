import { useState } from 'react'
import { Link } from 'react-router'

const statusLabels = {
    WANT: 'Want To Read',
    READING: 'Reading',
    READ: 'Finished',
    DNF: 'Did Not Finish',
}

function BookListRow({ book, onTagClick }) {
    const title =
        book.title ||
        book.book_title ||
        book.custom_title ||
        'Untitled'

    const coverUrl = book.cover_image || ''
    const [failedCoverUrl, setFailedCoverUrl] = useState(null)
    const showCover = Boolean(coverUrl) && failedCoverUrl !== coverUrl

    const ratingValue =
        typeof book.rating === 'number'
            ? book.rating
            : typeof book.rating === 'string' && book.rating.trim() !== ''
                ? Number(book.rating)
                : Number.NaN

    const rating =
        Number.isFinite(ratingValue)
            ? ratingValue.toFixed(1)
            : '—'

    const tags = Array.isArray(book.tags) ? book.tags : []

    return (
        <div className="dashboard-list__row" role="row">
            <div
                className="dashboard-list__cell dashboard-list__cover-cell"
                role="cell"
            >
                {showCover ? (
                    <img
                        src={coverUrl}
                        alt=""
                        className="dashboard-list__cover"
                        loading="lazy"
                        decoding="async"
                        onError={() => setFailedCoverUrl(coverUrl)}
                    />
                ) : (
                    <div className="dashboard-list__cover-placeholder" aria-hidden="true">
                        {title.trim().charAt(0) || '?'}
                    </div>
                )}
            </div>

            <div
                className="dashboard-list__cell dashboard-list__title"
                role="cell"
            >
                <Link
                    to={`/book/${book.id}`}
                    title={title}
                >
                    {title}
                </Link>
            </div>

            <div
                className="dashboard-list__cell dashboard-list__author"
                role="cell"
            >
                {book.author || 'Unknown Author'}
            </div>

            <div
                className="dashboard-list__cell dashboard-list__status"
                role="cell"
            >
                {statusLabels[book.status] || book.status || 'Unknown Status'}
            </div>

            <div
                className="dashboard-list__cell dashboard-list__rating"
                role="cell"
            >
                {rating}
            </div>

            <div
                className="dashboard-list__cell dashboard-list__tags"
                role="cell"
            >
                {tags.length > 0 ? (
                    <>
                        {tags.slice(0, 2).map(tag => (
                            onTagClick ? (
                                <button
                                    key={tag.id}
                                    type="button"
                                    className="dashboard-list__tag"
                                    onClick={() => onTagClick(tag.id)}
                                >
                                    #{tag.name}
                                </button>
                            ) : (
                                <span
                                    key={tag.id}
                                    className="dashboard-list__tag"
                                >
                                    #{tag.name}
                                </span>
                            )
                        ))}

                        {tags.length > 2 && (
                            <span className="dashboard-list__more-tags">
                                +{tags.length - 2}
                            </span>
                        )}
                    </>
                ) : (
                    <span className="dashboard-list__empty">—</span>
                )}
            </div>
        </div>
    )
}

export default BookListRow