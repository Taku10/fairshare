import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "./AuthContext";
import { apiGet } from "./api";
import CalendarSection from "./components/CalendarSection";
import ChatSection from "./components/ChatSection";
import ChoresSection from "./components/ChoresSection";
import ExpensesSection from "./components/ExpensesSection";
import Button from "./components/Button";
import HouseholdSettings from "./components/HouseholdSettings";
import HouseholdInvites from "./components/HouseholdInvites";
import HouseholdOnboarding from "./components/HouseholdOnboarding";
import PageHeader from "./components/PageHeader";
import OverviewSection from "./components/OverviewSection";
import ProfileSection from "./components/ProfileSection";
import RoommatesSection from "./components/RoommatesSection";
import StatusMessage from "./components/StatusMessage";
import ThemeToggle from "./components/ThemeToggle";

function FairShareApp() {
  const [activeTab, setActiveTab] = useState("overview");
  const [showProfile, setShowProfile] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileMenuRef = useRef(null);
  const profileDialog = useRef(null);
  const [profile, setProfile] = useState(null);
  const [households, setHouseholds] = useState([]);
  const [activeHouseholdId, setActiveHouseholdId] = useState("");
  const [householdsLoading, setHouseholdsLoading] = useState(true);
  const [householdError, setHouseholdError] = useState("");
  const requestSequence = useRef(0);
  const { currentUser, logout } = useAuth();
  const householdStorageKey = `fairshare:active-household:${currentUser?.uid || ""}`;

  const loadProfile = useCallback(async () => {
    try {
      const res = await apiGet("/roommates/me");
      setProfile(res.data);
    } catch (err) {
      console.error("Failed to load profile", err);
    }
  }, []);

  const loadHouseholds = useCallback(async (preferredId, deniedId) => {
    const requestId = ++requestSequence.current;
    try {
      setHouseholdsLoading(true);
      const res = await apiGet("/households");
      if (requestId !== requestSequence.current) return;
      const nextHouseholds = Array.isArray(res.data) ? res.data : [];
      setHouseholds(nextHouseholds);
      setActiveHouseholdId((currentId) => {
        const savedId = window.localStorage.getItem(householdStorageKey);
        const requestedId = preferredId || currentId || savedId;
        // A stale list may still contain the denied household. Do not
        // immediately remount it and repeat the failing request.
        const available = nextHouseholds.filter((item) => item._id !== deniedId);
        const nextId = available.some((household) => household._id === requestedId)
          ? requestedId
          : available[0]?._id || "";
        if (nextId) window.localStorage.setItem(householdStorageKey, nextId);
        else window.localStorage.removeItem(householdStorageKey);
        return nextId;
      });
      setHouseholdError("");
    } catch (err) {
      if (requestId !== requestSequence.current) return;
      console.error("Failed to load households", err);
      setHouseholdError("Failed to load your households. Please try again.");
    } finally {
      if (requestId === requestSequence.current) setHouseholdsLoading(false);
    }
  }, [householdStorageKey]);

  useEffect(() => {
    loadProfile();
    loadHouseholds();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!profileMenuOpen) return undefined;
    function closeOnOutsideClick(event) {
      if (!profileMenuRef.current?.contains(event.target)) setProfileMenuOpen(false);
    }
    function closeOnEscape(event) {
      if (event.key === "Escape") setProfileMenuOpen(false);
    }
    document.addEventListener("pointerdown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileMenuOpen]);

  useEffect(() => {
    if (showProfile) profileDialog.current.showModal();
  }, [showProfile]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeTab, activeHouseholdId]);

  const activeHousehold = useMemo(
    () => households.find((household) => household._id === activeHouseholdId) || null,
    [households, activeHouseholdId]
  );
  const isHouseholdOwner = Boolean(profile?._id) &&
    String(activeHousehold?.createdBy?._id || activeHousehold?.createdBy) === String(profile._id);

  const showOnboarding = activeTab === "onboarding" ||
    (!householdsLoading && households.length === 0 && !householdError);

  function selectHousehold(householdId) {
    if (householdId === "add") {
      setActiveTab("onboarding");
      return;
    }
    if (showOnboarding) setActiveTab("overview");
    setActiveHouseholdId(householdId);
    window.localStorage.setItem(householdStorageKey, householdId);
  }

  const handleHouseholdAccessError = useCallback(() => {
    // Clear inaccessible data even if refreshing the list fails.
    setHouseholds([]);
    setActiveHouseholdId("");
    return loadHouseholds(undefined, activeHouseholdId);
  }, [loadHouseholds, activeHouseholdId]);

  function updateInvite(householdId, invite) {
    setHouseholds((current) => current.map((household) =>
      household._id === householdId ? { ...household, ...invite } : household
    ));
  }

  const handleProfileClose = () => {
    profileDialog.current.close();
    setShowProfile(false);
    profileMenuRef.current?.querySelector("button")?.focus();
    loadProfile(); // Refresh profile data when modal closes
  };

  const activePage = {
    overview: { title: "Overview", description: "What needs your attention today." },
    chores: { title: "Chores", description: "Keep household tasks moving." },
    expenses: { title: "Expenses", description: "Track shared costs and balances." },
    calendar: { title: "Calendar", description: "See household events and bill reminders." },
    roommates: { title: "Members", description: "Manage people in this household." },
    settings: { title: "Settings", description: "Manage your household and membership." },
    chat: { title: "Chat", description: "Keep in touch with your household." },
  }[activeTab];

  const navigationItems = [
    { id: "overview", label: "Overview" },
    { id: "chores", label: "Chores" },
    { id: "expenses", label: "Expenses" },
    { id: "calendar", label: "Calendar" },
    { id: "roommates", label: "Members" },
    { id: "chat", label: "Chat" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div className="app-container app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <header className="app-header">
        <div className="header-content">
          <div className="app-header__inner">
            <PageHeader title="FairShare" description="Your household, perfectly balanced" />
            <div className="header-controls">
              <div className="header-household">
                <label htmlFor="active-household">Household</label>
                <select
                  id="active-household"
                  className="form-select"
                  value={activeTab === "onboarding" ? "add" : activeHouseholdId}
                  onChange={(event) => selectHousehold(event.target.value)}
                  disabled={householdsLoading || households.length === 0}
                >
                  {!activeHouseholdId && <option value="" disabled>{households.length ? "Select a household" : "No households"}</option>}
                  {households.map((household) => (
                    <option key={household._id} value={household._id}>{household.name}</option>
                  ))}
                  {households.length > 0 && <option value="add">Create or join a household…</option>}
                </select>
                <Button
                  variant="logout"
                  aria-label="Refresh households"
                  title="Refresh households"
                  onClick={() => loadHouseholds()}
                  disabled={householdsLoading}
                >
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
                    stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 2v6h-6" />
                  </svg>
                </Button>
              </div>
              <div className="profile-menu" ref={profileMenuRef}>
                <button
                  type="button"
                  className="profile-menu__trigger"
                  aria-label="Account menu"
                  aria-expanded={profileMenuOpen}
                  aria-controls="profile-menu-panel"
                  onClick={() => setProfileMenuOpen((open) => !open)}
                >
                  <span className="profile-menu__avatar" aria-hidden="true">
                    {(profile?.displayName || currentUser?.displayName || currentUser?.email || "U").slice(0, 1).toUpperCase()}
                  </span>
                  <span className="profile-menu__name">
                    {profile?.displayName || currentUser?.displayName || currentUser?.email?.split("@")[0]}
                  </span>
                  <svg aria-hidden="true" width="10" height="6" viewBox="0 0 10 6"><path fill="currentColor" d="M0 0h10L5 5z" /></svg>
                </button>
                <div id="profile-menu-panel" className="profile-menu__panel" hidden={!profileMenuOpen}>
                    <div className="profile-menu__identity">
                      <strong>{profile?.displayName || currentUser?.displayName || "Your account"}</strong>
                      <span>{currentUser?.email}</span>
                    </div>
                    <ThemeToggle />
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        setShowProfile(true);
                      }}
                    >
                      Edit profile
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        setProfileMenuOpen(false);
                        await logout();
                      }}
                    >
                      Sign out
                    </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      <div className="app-shell__body">
        <aside className="app-sidebar" aria-label="Application navigation">
          <nav className="tab-navigation" aria-label="Main navigation">
            {navigationItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`tab-button ${activeTab === item.id ? "active" : ""}`}
                aria-current={activeTab === item.id ? "page" : undefined}
              >
                {item.label}
              </button>
            ))}
          </nav>
        </aside>
        <div className="app-shell__main">
      {householdError && <StatusMessage variant="error">{householdError}</StatusMessage>}

      {/* Profile Modal */}
      {showProfile && (
        <dialog
          ref={profileDialog}
          className="profile-dialog"
          aria-label="Edit profile"
          onCancel={handleProfileClose}
          onClick={event => {
            if (event.target === event.currentTarget) handleProfileClose();
          }}
        >
            <button
              type="button"
              className="profile-dialog__close"
              aria-label="Close profile"
              onClick={handleProfileClose}
            >
              ×
            </button>
            <ProfileSection onClose={handleProfileClose} />
        </dialog>
      )}

      <main className="content" id="main-content" tabIndex={-1}>
        {showOnboarding ? (
          <HouseholdOnboarding onComplete={(householdId) => {
            setActiveTab("overview");
            loadHouseholds(householdId);
          }} />
        ) : (
          <PageHeader title={activePage.title} description={activePage.description} />
        )}
        {householdsLoading && <div className="loading">Loading households...</div>}
        {!householdsLoading && !activeHousehold && !showOnboarding && (
          <div className="empty-state">
            <p className="empty-state-text">Select or create a household to see its chores, expenses, members, and chat.</p>
          </div>
        )}
        {activeHousehold && activeTab === "overview" && (
          <OverviewSection
            key={`overview-${activeHouseholdId}`}
            householdId={activeHouseholdId}
            household={activeHousehold}
            currentUserId={profile?._id}
            isOwner={isHouseholdOwner}
            onNavigate={setActiveTab}
            onHouseholdAccessError={handleHouseholdAccessError}
          />
        )}
        {activeHousehold && activeTab === "chores" && (
          <ChoresSection
            key={`chores-${activeHouseholdId}`}
            currentUserId={profile?._id}
            householdId={activeHouseholdId}
            roommates={activeHousehold.members || []}
            onHouseholdAccessError={handleHouseholdAccessError}
          />
        )}
        {activeHousehold && activeTab === "expenses" && (
          <ExpensesSection
            currentUserId={profile?._id}
            key={`expenses-${activeHouseholdId}`}
            householdId={activeHouseholdId}
            roommates={activeHousehold.members || []}
            onHouseholdAccessError={handleHouseholdAccessError}
          />
        )}
        {activeHousehold && activeTab === "roommates" && isHouseholdOwner && (
          <HouseholdInvites
            key={activeHouseholdId}
            household={activeHousehold}
            onChange={updateInvite}
            onAccessError={handleHouseholdAccessError}
          />
        )}
        {activeHousehold && activeTab === "roommates" && (
          <RoommatesSection
            ownerId={activeHousehold.createdBy?._id || activeHousehold.createdBy}
            key={`members-${activeHouseholdId}`}
            householdId={activeHouseholdId}
            roommates={activeHousehold.members || []}
            currentUserId={profile?._id}
            isOwner={isHouseholdOwner}
            onHouseholdAccessError={handleHouseholdAccessError}
            onMembersChanged={() => loadHouseholds()}
          />
        )}
        {activeHousehold && activeTab === "settings" && (
          <HouseholdSettings
            key={activeHouseholdId}
            household={activeHousehold}
            currentUserId={profile?._id}
            isOwner={isHouseholdOwner}
            onHouseholdAccessError={handleHouseholdAccessError}
            onHouseholdChanged={() => loadHouseholds()}
          />
        )}
        {activeHousehold && activeTab === "chat" && (
          <ChatSection
            key={`chat-${activeHouseholdId}`}
            householdId={activeHouseholdId}
            household={activeHousehold}
            currentUserId={profile?._id}
            onHouseholdAccessError={handleHouseholdAccessError}
          />
        )}
        {activeHousehold && activeTab === "calendar" && (
          <CalendarSection
            key={`calendar-${activeHouseholdId}`}
            householdId={activeHouseholdId}
            roommates={activeHousehold.members || []}
            onHouseholdAccessError={handleHouseholdAccessError}
          />
        )}
      </main>
        </div>
      </div>
    </div>
  );
}
export default FairShareApp;
