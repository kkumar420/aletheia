import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import api from '../api/client'
import { useAuth } from '../context/AuthContext'

function SettingsPage() {
    const navigate = useNavigate()
    const { logout } = useAuth()

    const [isLightTheme, setIsLightTheme] = useState(
        () => localStorage.getItem('theme') === 'light'
    )

    const [stats, setStats] = useState({
        total: 0,
        finished: 0,
        reading: 0,
    })

    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    // Apply and persist the selected theme.
    useEffect(() => {
        document.body.classList.toggle('light-theme', isLightTheme)

        localStorage.setItem(
            'theme',
            isLightTheme ? 'light' : 'dark'
        )
    }, [isLightTheme])

    // Fetch books and calculate reading statistics.
    useEffect(() => {
        let cancelled = false

        async function fetchMetrics() {
            try {
                const { data } = await api.get('/userbooks/')

                if (cancelled) return

                const books = Array.isArray(data) ? data : []

                setStats({
                    total: books.length,
                    finished: books.filter(
                        book => book.status === 'READ'
                    ).length,
                    reading: books.filter(
                        book => book.status === 'READING'
                    ).length,
                })

            } catch (err) {
                if (!cancelled) {
                    setError(
                        err.response?.data?.detail ||
                        'Could not fetch your reading statistics.'
                    )
                }
            } finally {
                if (!cancelled) {
                    setLoading(false)
                }
            }
        }

        fetchMetrics()

        return () => {
            cancelled = true
        }
    }, [])

    // Handle theme changes.
    function handleThemeChange(e) {
        setIsLightTheme(e.target.checked)
    }

    // Log out using the existing AuthContext.
    function handleLogout() {
        logout()
        navigate('/login', { replace: true })
    }

    return (
        <main className="settings-page">

            {/* Page heading */}
            <div className="page-header">
                <Link to="/dashboard" className="back-link">
                    ← Back to Library
                </Link>
            </div>

            <h1>Settings</h1>

            {/* Reading statistics */}
            <section className="settings-card">

                <div className="settings-card__header">
                    <div className="settings-card__icon settings-card__icon--metrics">
                        📊
                    </div>

                    <div>
                        <h2>Reading Statistics</h2>
                        <p className="text-secondary">
                            An overview of your personal library.
                        </p>
                    </div>
                </div>

                {error && (
                    <p
                        className="detail-feedback detail-feedback--error"
                        role="alert"
                    >
                        {error}
                    </p>
                )}

                <div className="stats-grid">

                    <div className="stat-card">
                        <div className="stat-number">
                            {loading ? '—' : stats.total}
                        </div>

                        <div className="stat-label">
                            Total Books
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-number">
                            {loading ? '—' : stats.finished}
                        </div>

                        <div className="stat-label">
                            Finished
                        </div>
                    </div>

                    <div className="stat-card">
                        <div className="stat-number">
                            {loading ? '—' : stats.reading}
                        </div>

                        <div className="stat-label">
                            Currently Reading
                        </div>
                    </div>

                </div>
            </section>

            {/* Appearance preferences */}
            <section className="settings-card">

                <div className="settings-card__header">
                    <div className="settings-card__icon settings-card__icon--prefs">
                        🎨
                    </div>

                    <div>
                        <h2>Appearance</h2>
                        <p className="text-secondary">
                            Customize how Aletheia looks.
                        </p>
                    </div>
                </div>

                <div className="theme-toggle-row">

                    <div className="theme-toggle-row__info">
                        <h3>
                            {isLightTheme ? 'Light Mode' : 'Dark Mode'}
                        </h3>

                        <p className="text-secondary">
                            Switch between light and dark appearance.
                        </p>
                    </div>

                    <label className="theme-switch">
                        <input
                            type="checkbox"
                            checked={isLightTheme}
                            onChange={handleThemeChange}
                            aria-label="Enable light mode"
                        />

                        <span className="slider" />
                    </label>

                </div>
            </section>

            {/* Account actions */}
            <section className="settings-card settings-card--danger">

                <div className="settings-card__header">
                    <div className="settings-card__icon settings-card__icon--danger">
                        🚪
                    </div>

                    <div>
                        <h2>Account</h2>
                        <p className="text-secondary">
                            Manage your current session.
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    className="btn btn-danger-full"
                    onClick={handleLogout}
                >
                    Log Out
                </button>

            </section>

        </main>
    )
}

export default SettingsPage