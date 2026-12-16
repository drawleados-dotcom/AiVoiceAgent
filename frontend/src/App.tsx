import { lazy, Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { GuestOnly, RequireAuth, RequirePasswordChange } from "@/components/auth/guards";
import { AppThemeController } from "@/components/theme/AppThemeController";
import { PageLoader } from "@/components/ui/Feedback";
import { Toaster } from "@/components/ui/Toaster";
import { VersionBadge } from "@/components/ui/VersionBadge";
import { useViewportHeight } from "@/hooks/useViewportHeight";
import { AppLayout, ModuleLayout } from "@/layouts/AppLayout";
import { useAuthStore } from "@/stores/authStore";

const LoginPage = lazy(() => import("@/pages/LoginPage"));
const ChangePasswordPage = lazy(() => import("@/pages/ChangePasswordPage"));
const NotFoundPage = lazy(() => import("@/pages/NotFoundPage"));

const ChatPage = lazy(() => import("@/modules/chat/ChatPage"));

const VoiceOverview = lazy(() => import("@/modules/voice/VoiceOverview"));
const NewVoiceAgentBuilder = lazy(() => import("@/modules/new-voice/AgentBuilder"));
const VoiceAgents = lazy(() => import("@/modules/voice/VoiceAgents"));
const CallHistory = lazy(() => import("@/modules/voice/CallHistory"));
const CallTranscripts = lazy(() => import("@/modules/voice/CallTranscripts"));
const VoiceSettingsPage = lazy(() => import("@/modules/voice/VoiceSettingsPage"));

const WaInbox = lazy(() => import("@/modules/whatsapp/Inbox"));
const WaContacts = lazy(() => import("@/modules/whatsapp/Contacts"));
const WaTemplates = lazy(() => import("@/modules/whatsapp/Templates"));
const WaAutomation = lazy(() => import("@/modules/whatsapp/Automation"));
const WaSettingsPage = lazy(() => import("@/modules/whatsapp/WhatsAppSettingsPage"));

const OsOverview = lazy(() => import("@/modules/os/OsOverview"));
const OsSystems = lazy(() => import("@/modules/os/ConnectedSystems"));
const OsApi = lazy(() => import("@/modules/os/ApiConnections"));
const OsActivity = lazy(() => import("@/modules/os/SystemActivity"));
const OsActions = lazy(() => import("@/modules/os/AiActions"));
const OsSettingsPage = lazy(() => import("@/modules/os/OsSettingsPage"));

const TrackerOverview = lazy(() => import("@/modules/tracker/TrackerOverview"));
const TrackerProjects = lazy(() => import("@/modules/tracker/Projects"));
const TrackerTasks = lazy(() => import("@/modules/tracker/Tasks"));
const TrackerTable = lazy(() => import("@/modules/tracker/TableView"));
const TrackerCalendar = lazy(() => import("@/modules/tracker/CalendarView"));
const TrackerActivity = lazy(() => import("@/modules/tracker/TrackerActivity"));

const SettingsAi = lazy(() => import("@/modules/settings/AiSettings"));
const SettingsVoice = lazy(() => import("@/modules/voice/VoiceSettingsPage"));
const SettingsWhatsApp = lazy(() =>
  import("@/modules/whatsapp/WhatsAppSettingsPage").then((m) => ({ default: m.WhatsAppSettingsFull })),
);
const SettingsOs = lazy(() => import("@/modules/os/OsSettingsPage"));
const SettingsEmail = lazy(() => import("@/modules/settings/EmailSettings"));
const SettingsNotifications = lazy(() => import("@/modules/settings/NotificationSettings"));
const SettingsApplication = lazy(() => import("@/modules/settings/ApplicationSettings"));
const SettingsAppearance = lazy(() => import("@/modules/settings/AppearanceSettings"));

const AccountProfile = lazy(() => import("@/modules/account/ProfilePage"));
const AccountTeam = lazy(() => import("@/modules/account/TeamPage"));
const AccountPassword = lazy(() => import("@/modules/account/PasswordPage"));
const AccountSignIn = lazy(() => import("@/modules/account/SignInMethodsPage"));
const AccountSessions = lazy(() => import("@/modules/account/SessionsPage"));
const AccountActivity = lazy(() => import("@/modules/account/SecurityActivityPage"));

const VOICE_TABS = [
  { to: "/voice/overview", label: "Overview" },
  { to: "/voice/agents", label: "Voice Agents" },
  { to: "/voice/calls", label: "Call History" },
  { to: "/voice/transcripts", label: "Call Transcripts" },
  { to: "/voice/settings", label: "Voice Settings" },
];

const WA_TABS = [
  { to: "/whatsapp/inbox", label: "Inbox" },
  { to: "/whatsapp/contacts", label: "Contacts" },
  { to: "/whatsapp/templates", label: "Templates" },
  { to: "/whatsapp/automation", label: "Automation" },
  { to: "/whatsapp/settings", label: "Settings" },
];

const OS_TABS = [
  { to: "/os/overview", label: "Overview" },
  { to: "/os/systems", label: "Connected Systems" },
  { to: "/os/api", label: "API Connections" },
  { to: "/os/activity", label: "System Activity" },
  { to: "/os/actions", label: "AI Actions" },
  { to: "/os/settings", label: "Settings" },
];

const TRACKER_TABS = [
  { to: "/tracker/overview", label: "Overview" },
  { to: "/tracker/projects", label: "Projects" },
  { to: "/tracker/tasks", label: "Tasks" },
  { to: "/tracker/table", label: "Table View" },
  { to: "/tracker/calendar", label: "Calendar" },
  { to: "/tracker/activity", label: "Activity" },
];

const SETTINGS_TABS = [
  { to: "/settings/ai", label: "AI Models" },
  { to: "/settings/voice", label: "Voice" },
  { to: "/settings/whatsapp", label: "WhatsApp" },
  { to: "/settings/email", label: "Email" },
  { to: "/settings/os", label: "OS Connections" },
  { to: "/settings/notifications", label: "Notifications" },
  { to: "/settings/application", label: "Application Settings" },
  { to: "/settings/appearance", label: "Appearance", permission: "appearance.manage" },
];

const ACCOUNT_TABS = [
  { to: "/account/profile", label: "Profile" },
  { to: "/account/team", label: "Team", permission: "users.manage" },
  { to: "/account/password", label: "Password" },
  { to: "/account/sign-in", label: "Sign-in Methods" },
  { to: "/account/sessions", label: "Sessions" },
  { to: "/account/activity", label: "Security Activity" },
];

export default function App() {
  useViewportHeight();
  const init = useAuthStore((s) => s.init);
  useEffect(() => {
    void init();
  }, [init]);

  return (
    <BrowserRouter>
      <AppThemeController />
      <Suspense fallback={<PageLoader className="app-height" />}>
        <Routes>
          <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
          <Route path="/change-password" element={<RequirePasswordChange><ChangePasswordPage /></RequirePasswordChange>} />

          <Route element={<RequireAuth><AppLayout /></RequireAuth>}>
            <Route index element={<Navigate to="/chat" replace />} />
            <Route path="chat/:conversationId?" element={<ChatPage />} />
            <Route path="new-voice" element={<NewVoiceAgentBuilder />} />

            <Route path="voice" element={<ModuleLayout tabs={VOICE_TABS} />}>
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<VoiceOverview />} />
              <Route path="agents" element={<VoiceAgents />} />
              <Route path="calls" element={<CallHistory />} />
              <Route path="transcripts/:callId?" element={<CallTranscripts />} />
              <Route path="settings" element={<VoiceSettingsPage />} />
            </Route>

            <Route path="whatsapp" element={<ModuleLayout tabs={WA_TABS} />}>
              <Route index element={<Navigate to="inbox" replace />} />
              <Route path="inbox/:conversationId?" element={<WaInbox />} />
              <Route path="contacts" element={<WaContacts />} />
              <Route path="templates" element={<WaTemplates />} />
              <Route path="automation" element={<WaAutomation />} />
              <Route path="settings" element={<WaSettingsPage />} />
            </Route>

            <Route path="os" element={<ModuleLayout tabs={OS_TABS} />}>
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<OsOverview />} />
              <Route path="systems" element={<OsSystems />} />
              <Route path="api" element={<OsApi />} />
              <Route path="activity" element={<OsActivity />} />
              <Route path="actions" element={<OsActions />} />
              <Route path="settings" element={<OsSettingsPage />} />
            </Route>

            <Route path="tracker" element={<ModuleLayout tabs={TRACKER_TABS} />}>
              <Route index element={<Navigate to="overview" replace />} />
              <Route path="overview" element={<TrackerOverview />} />
              <Route path="projects" element={<TrackerProjects />} />
              <Route path="tasks" element={<TrackerTasks />} />
              <Route path="table" element={<TrackerTable />} />
              {/* The Kanban board became the Table View; keep old links working. */}
              <Route path="board" element={<Navigate to="/tracker/table" replace />} />
              <Route path="calendar" element={<TrackerCalendar />} />
              <Route path="activity" element={<TrackerActivity />} />
            </Route>

            <Route path="settings" element={<ModuleLayout tabs={SETTINGS_TABS} />}>
              <Route index element={<Navigate to="ai" replace />} />
              {/* Moved to Account; keep old links working. */}
              <Route path="profile" element={<Navigate to="/account/profile" replace />} />
              <Route path="authentication" element={<Navigate to="/account/password" replace />} />
              <Route path="ai" element={<SettingsAi />} />
              <Route path="voice" element={<SettingsVoice />} />
              <Route path="whatsapp" element={<SettingsWhatsApp />} />
              <Route path="email" element={<SettingsEmail />} />
              <Route path="os" element={<SettingsOs />} />
              <Route path="notifications" element={<SettingsNotifications />} />
              <Route path="application" element={<SettingsApplication />} />
              <Route path="appearance" element={<SettingsAppearance />} />
            </Route>

            <Route path="account" element={<ModuleLayout tabs={ACCOUNT_TABS} />}>
              <Route index element={<Navigate to="profile" replace />} />
              <Route path="profile" element={<AccountProfile />} />
              <Route path="team" element={<AccountTeam />} />
              {/* The User ID page became Team; keep old links working. */}
              <Route path="user-id" element={<Navigate to="/account/team" replace />} />
              <Route path="password" element={<AccountPassword />} />
              <Route path="sign-in" element={<AccountSignIn />} />
              <Route path="sessions" element={<AccountSessions />} />
              <Route path="activity" element={<AccountActivity />} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
      <Toaster />
      <VersionBadge />
    </BrowserRouter>
  );
}
