import { BrowserRouter, Routes, Route, Navigate } from 'react-router'
import { AuthProvider } from './context/AuthContext'
import { ProtectedRoute, GuestRoute } from './components/RouteGuards'
import { useEffect } from 'react'

import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import DashboardPage from './pages/DashboardPage'
import BookDetailsPage from './pages/BookDetailsPage'
import AddBookPage from './pages/AddBookPage'
import SettingsPage from './pages/SettingsPage'

function App() {
    useEffect(() => {
        const savedTheme = localStorage.getItem('theme')

        document.body.classList.toggle(
            'light-theme',
            savedTheme === 'light'
        )
    }, [])


    return (
        <AuthProvider>
            <BrowserRouter>
                <Routes>
                    <Route path="/" element={<Navigate to="/dashboard" replace />} />

                    <Route
                        path="/login"
                        element={
                            <GuestRoute>
                                <LoginPage />
                            </GuestRoute>
                        }
                    />

                    <Route
                        path="/register"
                        element={
                            <GuestRoute>
                                <RegisterPage />
                            </GuestRoute>
                        }
                    />

                    <Route
                        path="/dashboard"
                        element={
                            <ProtectedRoute>
                                <DashboardPage />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/book/:id"
                        element={
                            <ProtectedRoute>
                                <BookDetailsPage />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/add-book"
                        element={
                            <ProtectedRoute>
                                <AddBookPage />
                            </ProtectedRoute>
                        }
                    />

                    <Route
                        path="/settings"
                        element={
                            <ProtectedRoute>
                                <SettingsPage />
                            </ProtectedRoute>
                        }
                    />
                </Routes>
            </BrowserRouter>
        </AuthProvider>
    )
}

export default App