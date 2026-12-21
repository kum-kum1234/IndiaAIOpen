import { BrowserRouter, Link, NavLink, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import Home from "./pages/Home";
import MatchCentre from "./pages/MatchCentre";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Profile from "./pages/Profile";
import Admin from "./pages/Admin";

function Header() {
  const { user, logout } = useAuth();
  return (
    <header className="app-header">
      <Link to="/" className="logo">Krik<span>buzz</span> Live</Link>
      <nav className="nav-links desktop-only" aria-label="Main">
        <NavLink to="/" end>Matches</NavLink>
        {user?.role === "admin" && <NavLink to="/admin">Admin</NavLink>}
        {user ? (
          <>
            <NavLink to="/profile">{user.name}</NavLink>
            <button className="secondary" onClick={logout}>Log out</button>
          </>
        ) : (
          <>
            <NavLink to="/login">Log in</NavLink>
            <NavLink to="/signup">Sign up</NavLink>
          </>
        )}
      </nav>
    </header>
  );
}

function BottomNav() {
  const { user } = useAuth();
  return (
    <nav className="bottom-nav" aria-label="Mobile">
      <NavLink to="/" end>Home</NavLink>
      <NavLink to="/matches/demo">Match</NavLink>
      <NavLink to={user ? "/profile" : "/login"}>{user ? "Profile" : "Login"}</NavLink>
    </nav>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Header />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/matches/:matchId" element={<MatchCentre />} />
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Signup />} />
            <Route path="/profile" element={<Profile />} />
            <Route path="/admin" element={<Admin />} />
            <Route path="*" element={<Home />} />
          </Routes>
        </main>
        <BottomNav />
      </BrowserRouter>
    </AuthProvider>
  );
}
