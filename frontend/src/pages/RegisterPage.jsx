import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../context/AuthContext'

import api from '../api/client'
import AuthLayout from '../components/AuthLayout'

// Convert Django REST Framework validation errors into readable text.
function formatDRFErrors(errorData) {
    if (typeof errorData === 'string' && errorData.trim()) {
        return errorData
    }

    const messages = []

    function collect(value, label = '') {
        if (Array.isArray(value)) {
            value.forEach(message => collect(message, label))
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
            Object.entries(value).forEach(([field, nestedValue]) => {
                const fieldLabel = field
                    .replace(/_/g, ' ')
                    .replace(/\b\w/g, character => character.toUpperCase())
                const nextLabel = field === 'non_field_errors'
                    ? label
                    : label
                        ? `${label} / ${fieldLabel}`
                        : fieldLabel

                collect(nestedValue, nextLabel)
            })
        }
    }

    collect(errorData)
    return messages.join(' ') || 'Registration failed. Please try again.'
}

function RegisterPage() {
    const { login } = useAuth()
    const navigate = useNavigate()

    const [username, setUsername] = useState('')
    const [email, setEmail] = useState('')
    const [password, setPassword] = useState('')
    const [confirmPassword, setConfirmPassword] = useState('')
    const [error, setError] = useState('')
    const [isSubmitting, setIsSubmitting] = useState(false)

    async function handleSubmit(event) {
        event.preventDefault()
        setError('')

        // Client-side validation.
        if (password !== confirmPassword) {
            setError('Passwords do not match.')
            return
        }

        if (password.length < 8) {
            setError('Password must be at least 8 characters.')
            return
        }

        setIsSubmitting(true)

        try {
            // 1. Create the account.
            try {
                await api.post('/register/', {
                    username: username.trim(),
                    email: email.trim(),
                    password,
                })
            } catch (registrationError) {
                console.error('Registration error:', registrationError)

                setError(
                    registrationError.response
                        ? formatDRFErrors(registrationError.response.data)
                        : 'Unable to connect. Please check your connection and try again.'
                )
                return
            }

            // 2. Automatically log in the newly registered user.
            try {
                const tokenResponse = await api.post('/token/', {
                    username: username.trim(),
                    password,
                })

                login(tokenResponse.data)
                navigate('/dashboard', { replace: true })
            } catch (loginError) {
                // The account was created; only automatic sign-in failed.
                console.error('Automatic login after registration failed:', loginError)
                navigate('/login', {
                    replace: true,
                    state: {
                        notice: 'Your account has been created. Please sign in.',
                    },
                })
            }
        } finally {
            setIsSubmitting(false)
        }
    }

    return (
        <AuthLayout
            tagline="Begin building your personal library"
            footerText="Already have an account?"
            footerLinkText="Log in"
            footerLinkTo="/login"
        >
            <form onSubmit={handleSubmit}>
                <div className="form-group">
                    <label htmlFor="reg-username">Username</label>

                    <input
                        type="text"
                        id="reg-username"
                        name="username"
                        className="input"
                        placeholder="Choose a username"
                        autoComplete="username"
                        value={username}
                        onChange={(event) => setUsername(event.target.value)}
                        required
                    />
                </div>

                <div className="form-group">
                    <label htmlFor="reg-email">
                        Email <span className="text-secondary text-sm">(optional)</span>
                    </label>

                    <input
                        type="email"
                        id="reg-email"
                        name="email"
                        className="input"
                        placeholder="you@example.com"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                    />
                </div>

                <div className="form-group">
                    <label htmlFor="reg-password">Password</label>

                    <input
                        type="password"
                        id="reg-password"
                        name="password"
                        className="input"
                        placeholder="Create a password"
                        autoComplete="new-password"
                        minLength={8}
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        required
                    />
                </div>

                <div className="form-group">
                    <label htmlFor="reg-confirm">Confirm Password</label>

                    <input
                        type="password"
                        id="reg-confirm"
                        name="confirm-password"
                        className="input"
                        placeholder="Repeat your password"
                        autoComplete="new-password"
                        minLength={8}
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        required
                    />
                </div>

                <button
                    type="submit"
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: '0.5rem' }}
                    disabled={isSubmitting}
                >
                    {isSubmitting ? 'Creating account...' : 'Create Account'}
                </button>

                <div
                    id="register-error"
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

export default RegisterPage