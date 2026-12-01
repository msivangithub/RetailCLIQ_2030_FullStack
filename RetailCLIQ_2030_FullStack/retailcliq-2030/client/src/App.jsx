import { Routes, Route, Navigate } from 'react-router-dom';
import { useApp } from './auth/AuthContext';
import Login from './pages/Login';
import Shell from './layout/Shell';
import Home from './pages/Home';
import ModulePage from './pages/ModulePage';
import ScreenPage from './pages/ScreenPage';

export default function App() {
  const { user, boot, ready } = useApp();
  if (!ready) return <div className="empty" style={{ paddingTop: '30vh' }}><span className="spin" /> Starting…</div>;
  if (!user) return <Login />;
  if (!boot) return <div className="empty" style={{ paddingTop: '30vh' }}><span className="spin" /> Loading your workspace…</div>;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/m/:key" element={<ModulePage />} />
        <Route path="/s/:id" element={<ScreenPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Shell>
  );
}
