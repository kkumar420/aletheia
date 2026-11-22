import { Navigate } from 'react-router'
import { useAuth } from '../context/AuthContext'

function hasStoredAccessToken() {
    try {
        return (
            typeof window !== 'undefined' &&
            Boolean(window.localStorage.getItem('access'))
        )
    } catch {
        // Fail closed when browser storage is unavailable.
        return false
    }
}

export function ProtectedRoute({ children }) {
    const { isAuthenticated } = useAuth()
    const hasAccessToken = hasStoredAccessToken()

    if (!isAuthenticated || !hasAccessToken) {
        return <Navigate to="/login" replace />
    }

    return children
}

export function GuestRoute({ children }) {
    const { isAuthenticated } = useAuth()
    const hasAccessToken = hasStoredAccessToken()

    if (isAuthenticated && hasAccessToken) {
        return <Navigate to="/dashboard" replace />
    }

    return children
}