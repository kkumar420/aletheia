import { createContext, useContext, useEffect, useState } from 'react'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
    const [isAuthenticated, setIsAuthenticated] = useState(
        () => Boolean(localStorage.getItem('access'))
    )

    // Recheck authentication when a page is restored from browser history.
    useEffect(() => {
        function syncAuthState() {
            setIsAuthenticated(
                Boolean(localStorage.getItem('access'))
            )
        }

        window.addEventListener('pageshow', syncAuthState)
        window.addEventListener('storage', syncAuthState)

        return () => {
            window.removeEventListener('pageshow', syncAuthState)
            window.removeEventListener('storage', syncAuthState)
        }
    }, [])

    function login(tokens) {
        localStorage.setItem('access', tokens.access)
        localStorage.setItem('refresh', tokens.refresh)

        setIsAuthenticated(true)
    }

    function logout() {
        localStorage.removeItem('access')
        localStorage.removeItem('refresh')

        setIsAuthenticated(false)
    }

    return (
        <AuthContext.Provider
            value={{ isAuthenticated, login, logout }}
        >
            {children}
        </AuthContext.Provider>
    )
}

export function useAuth() {
    return useContext(AuthContext)
}