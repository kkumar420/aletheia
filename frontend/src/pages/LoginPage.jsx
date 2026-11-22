import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useAuth } from '../context/AuthContext'

import api from '../api/client'
import AuthLayout from '../components/AuthLayout'

function formatApiErrors(errorData, fallback) {
    if (typeof errorData === 'string' && errorData.trim()) {
        return errorData
    }

    const priorityKeys = ['detail', 'non_field_errors', 'error', 'message']
    const messages = []

    function collect(value, label = '') {
        if (Array.isArray(value)) {
            value.forEach(item => collect(item, label))
            return
        }

        if (typeof value === 'string' || typeof value === 'number') {
            const message = String(value).trim()
            if (message) {
                messages.push(label ? `${label}: ${message}` : message)
            }
            return
        }

        if (value && typeof value === 'object') {
            Object.entries(value).forEach(([key, nestedValue]) => {
                const fieldLabel = key
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, character => character.toUpperCase())
                const nextLabel = key === 'non_field_errors'
                    ? label
                    : label
                        ? `${label} / ${fieldLabel}`
                        : fieldLabel

                collect(nestedValue, nextLabel)
            })
        }
    }

    if (errorData && typeof errorData === 'object' && !Array.isArray(errorData)) {
        for (const key of priorityKeys) {
            if (errorData[key] !== undefined) {
                collect(errorData[key])
                if (messages.length) return messages.join(' ')
            }
        }

        const remainingErrors = Object.fromEntries(
            Object.entries(errorData).filter(([key]) => !priorityKeys.includes(key))
        )
        collect(remainingErrors)
    } else {
        collect(errorData)
    }

    return messages.join(' ') || fallback
}

function LoginPage() {
    const { login } = useAuth()
    const navigate = useNavigate()
    const location = useLocation()

    const [username, setUsername] = useState('')
    const [password, setPassword] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState(location.state?.notice || '')
    const [isSubmitting, setIsSubmitting] = useState(false)

    async function handleSubmit(event) {
        event.preventDefault()

        setError('')
        setNotice('')
        setIsSubmitting(true)

        try {
            const response = await api.post('/token/', {
                username: username.trim(),
                password,
            })

            // Store the JWT tokens.
            login(response.data)

            // Navigate to the React dashboard.
            navigate('/dashboard', { replace: true })
        } catch (submitError) {
            setError(
                submitError.response
                    ? formatApiErrors(
                        submitError.response.data,
                        'Login failed. Please check your credentials.'
                    )
                    : 'Unable to connect. Please check your connection and try again.'
            )
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <AuthLayout
            tagline="Organize what shapes your understanding"
            footerText="Don't have an account?"
            footerLinkText="Create one"
            footerLinkTo="/register"
        >
            {notice && (
                <p className="text-secondary text-sm" role="status">
                    {notice}
                </p>
            )}

            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label htmlFor="username">Username</label>

                    <input
                        type="text"
                        id="username"
                        name="username"
                        className="input"
                        placeholder="Enter username"
                        autoComplete="username"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        required
                    />
                </div>

                <div className="form-group">
                    <label htmlFor="password">Password</label>

                    <input
                        type="password"
                        id="password"
                        name="password"
                        className="input"
                        placeholder="Enter password"
                        autoComplete="current-password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                    />
                </div>

                <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: '0.5rem' }}
                    disabled={isSubmitting}
                >
                    {isSubmitting ? 'Signing in...' : 'Sign In'}
                </button>

                <div
                    id="login-error"
                    className="error-message"
                    role="alert"
                    style={{ display: error ? 'block' : 'none' }}
                >
                    {error}
                </div>
            </form>
        </AuthLayout>
    )
}

export default LoginPage