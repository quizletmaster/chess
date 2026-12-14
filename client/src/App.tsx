import { Link, Route, Routes } from 'react-router';
import { IS_PAGES } from './config';
import { NavBar } from './components/NavBar';
import { Analysis } from './pages/Analysis';
import { FriendChallenge } from './pages/FriendChallenge';
import { OnlineGame } from './pages/OnlineGame';
import { PlayOnline } from './pages/PlayOnline';
import { AuthPage } from './pages/AuthPage';
import { GameReplay } from './pages/GameReplay';
import { Home } from './pages/Home';
import { PlayComputer } from './pages/PlayComputer';
import { Profile } from './pages/Profile';
import { Puzzles } from './pages/Puzzles';
import { WhoIsPlaying } from './pages/WhoIsPlaying';
import { useTitle } from './lib/format';

export function App() {
  return (
    <>
      <NavBar />
      <main className="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/play/computer" element={<PlayComputer />} />
          <Route path="/play/online" element={<PlayOnline />} />
          <Route path="/play/friend" element={<PlayOnline friendMode key="friend" />} />
          <Route path="/play/friend/:id" element={<FriendChallenge />} />
          <Route path="/play/live/:id" element={<OnlineGame />} />
          <Route path="/puzzles" element={<Puzzles />} />
          <Route path="/analysis" element={<Analysis />} />
          {/* The GitHub Pages build has local players instead of accounts. */}
          <Route path="/login" element={IS_PAGES ? <WhoIsPlaying key="who" /> : <AuthPage mode="login" key="login" />} />
          <Route
            path="/signup"
            element={IS_PAGES ? <WhoIsPlaying startAdding key="who-new" /> : <AuthPage mode="signup" key="signup" />}
          />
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
