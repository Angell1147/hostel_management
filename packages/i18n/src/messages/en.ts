const en = {
  appName: "Hostel Management",
  tagline:
    "Allotment, mess, fees, security, notices and marketplace in one place.",
  signIn: "Sign in",
  signUp: "Create account",
  signOut: "Sign out",
  email: "College email",
  password: "Password",
  name: "Full name",
  submit: "Continue",
  dashboard: "Dashboard",
  hostels: "Hostels",
  welcome: "Welcome",
  language: "Language",
  loading: "Loading...",
  haveAccount: "Already have an account?",
  noAccount: "New here?",
  signInSubtitle: "Use your college email to continue.",
  signUpSubtitle:
    "Register with your college email. An administrator verifies accounts.",
  accountCreated: "Account created. You can sign in now.",
  dashboardSubtitle: "Foundation status for your account.",
  role: "Role",
  noRoles: "No role assigned yet",
  rooms: "Rooms",
  beds: "Beds",
  m0Notice:
    "M0 foundation is running: auth, database schema, RBAC and seed data.",
} as const;

export default en;
export type MessageKey = keyof typeof en;
