import { Link, Route, Routes } from 'react-router';
import { NavBar } from './components/NavBar';
import { Analysis } from './pages/Analysis';
import { AuthPage } from './pages/AuthPage';
import { GameReplay } from './pages/GameReplay';
import { Home } from './pages/Home';
import { PlayComputer } from './pages/PlayComputer';
import { Profile } from './pages/Profile';
import { Puzzles } from './pages/Puzzles';
import { useTitle } from './lib/format';

export function App() {
  return (
    <>
      <NavBar />
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/play/computer" element={<PlayComputer />} />
          <Route path="/puzzles" element={<Puzzles />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/login" element={<AuthPage mode="login" key="login" />} />
          <Route path="/signup" element={<AuthPage mode="signup" key="signup" />} />
          <Route path="/u/:username" element={<Profile />} />
          <Route path="/game/:id" element={<GameReplay />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </>
  );
}

function NotFound() {
  useTitle('Page not found');
  return (
    <div className="page narrow">
      <div className="panel">
        <h1 className="panel-title large">Page not found</h1>
        <p className="muted">That page doesn't exist.</p>
        <Link to="/" className="button">
          Go home
        </Link>
      </div>
    </div>
  );
}
