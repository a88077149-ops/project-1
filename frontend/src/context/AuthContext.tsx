import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { apiRequest, getStoredToken, setStoredToken } from '../lib/api';
import { TRANSLATIONS, type Language } from '../i18n/translations';

export interface UserProfile {
  id: string;
  name: string;
  email: string | null;
  role: 'owner' | 'finder' | 'admin';
  preferredLanguage?: Language;
  isVerified?: boolean;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type: string;
  relatedMatchId?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface AuthContextValue {
  user: UserProfile | null;
  loading: boolean;
  notifications: NotificationItem[];
  unreadCount: number;
  darkMode: boolean;
  language: Language;
  t: (key: string) => string;
  toggleDarkMode: () => void;
  setLanguage: (lang: Language) => void;
  loginWithToken: (token: string, user: UserProfile) => void;
  logout: () => void;
  refreshNotifications: () => Promise<void>;
  markNotificationRead: (id: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('findit_dark') === 'true';
  });
  const [language, setLangState] = useState<Language>(() => {
    const saved = localStorage.getItem('findit_lang');
    return saved === 'te' || saved === 'hi' ? saved : 'en';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    localStorage.setItem('findit_dark', String(darkMode));
  }, [darkMode]);

  const setLanguage = useCallback(
    (lang: Language) => {
      setLangState(lang);
      localStorage.setItem('findit_lang', lang);
      if (user) {
        apiRequest('/auth/me', {
          method: 'PUT',
          body: JSON.stringify({ preferredLanguage: lang }),
        }).catch(() => {});
      }
    },
    [user]
  );

  const t = useCallback(
    (key: string) => TRANSLATIONS[language]?.[key] || TRANSLATIONS.en[key] || key,
    [language]
  );

  const refreshNotifications = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const data = await apiRequest<{ notifications: NotificationItem[] }>('/notifications');
      setNotifications(data.notifications);
    } catch {
      // Ignore transient errors
    }
  }, []);

  const markNotificationRead = useCallback(async (id: string) => {
    await apiRequest(`/notifications/${id}/read`, { method: 'PATCH' });
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }
    apiRequest<UserProfile>('/auth/me')
      .then((u) => {
        setUser(u);
        if (u.preferredLanguage && ['en', 'te', 'hi'].includes(u.preferredLanguage)) {
          setLangState(u.preferredLanguage);
        }
        return refreshNotifications();
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [refreshNotifications]);

  // Real-time WebSocket connection for notifications
  useEffect(() => {
    const token = getStoredToken();
    if (!user || !token) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?token=${encodeURIComponent(token)}`;
    const ws = new WebSocket(wsUrl);

    ws.onmessage = (evt) => {
      try {
        const data = JSON.parse(evt.data);
        if (data.event === 'notification' && data.notification) {
          setNotifications((prev) => [{ ...data.notification, isRead: false }, ...prev]);
        }
      } catch {
        // Ignore
      }
    };

    return () => {
      ws.close();
    };
  }, [user]);

  const loginWithToken = (token: string, nextUser: UserProfile) => {
    setStoredToken(token);
    setUser(nextUser);
    refreshNotifications();
  };

  const logout = () => {
    setStoredToken(null);
    setUser(null);
    setNotifications([]);
  };

  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        notifications,
        unreadCount,
        darkMode,
        language,
        t,
        toggleDarkMode: () => setDarkMode((d) => !d),
        setLanguage,
        loginWithToken,
        logout,
        refreshNotifications,
        markNotificationRead,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
