"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Cpu,
  Lock,
  Mail,
  User,
  Shield,
  Eye,
  EyeOff,
  LogIn,
  UserPlus,
  AlertCircle,
  CheckCircle2,
  Sun,
  Moon,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useTheme } from "@/context/ThemeContext";
import { UserRole } from "@/utils/apiClient";

const ROLES: { value: UserRole; label: string; note?: string }[] = [
  { value: "user", label: "User" },
  { value: "supervisor", label: "Supervisor" },
  { value: "manager", label: "Manager" },
  { value: "admin", label: "Admin", note: "Single active login" },
  { value: "superadmin", label: "Super Admin", note: "Single active login" },
];

export default function LoginPage() {
  const router = useRouter();
  const { login, register, sessionMessage, clearSessionMessage } = useAuth();
  const { colors, fonts, mode, toggleMode } = useTheme();

  const [tab, setTab] = useState<"login" | "register">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("user");
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    clearSessionMessage();
    setIsSubmitting(true);

    try {
      if (tab === "login") {
        await login(email.trim(), password);
        router.replace("/");
      } else {
        await register(name.trim(), email.trim(), password, role);
        setSuccessMsg("Account created! You can now sign in.");
        setTab("login");
        setPassword("");
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : "Authentication error occurred."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      style={{ backgroundColor: colors.bgPrimary }}
      className="min-h-screen w-full flex flex-col items-center justify-center p-4 relative"
    >
      {/* Top-right Theme Toggle */}
      <button
        type="button"
        onClick={toggleMode}
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
          color: colors.textPrimary,
          fontSize: fonts.xs,
        }}
        className="absolute top-5 right-5 flex items-center gap-2 px-3 py-2 rounded-xl border font-medium hover:opacity-85 transition"
      >
        {mode === "dark" ? (
          <>
            <Sun className="h-4 w-4 text-amber-400" />
            <span>Light Mode</span>
          </>
        ) : (
          <>
            <Moon className="h-4 w-4 text-sky-600" />
            <span>Dark Mode</span>
          </>
        )}
      </button>

      <div
        style={{
          backgroundColor: colors.bgCard,
          borderColor: colors.border,
        }}
        className="w-full max-w-md border rounded-2xl p-7 shadow-2xl space-y-6"
      >
        {/* Dynamic Title: Login vs Sign Up */}
        <div className="text-center space-y-1.5">
          
          <h1
            style={{ fontSize: fonts["2xl"], color: colors.textPrimary }}
            className="font-extrabold tracking-tight"
          >
            {tab === "login" ? "Login" : "Sign Up"}
          </h1>
          
        </div>

        {/* Mode Tabs: Sign In / Create Account */}
        <div
          style={{
            backgroundColor: colors.bgPrimary,
            borderColor: colors.border,
          }}
          className="grid grid-cols-2 p-1 rounded-xl border gap-1"
        >
          <button
            type="button"
            onClick={() => {
              setTab("login");
              setErrorMsg(null);
            }}
            style={{
              fontSize: fonts.sm,
              backgroundColor: tab === "login" ? colors.accentBg : "transparent",
              color: tab === "login" ? colors.accent : colors.textMuted,
            }}
            className="py-2 rounded-lg font-bold transition flex items-center justify-center gap-2"
          >
            <LogIn className="h-4 w-4" />
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("register");
              setErrorMsg(null);
              setSuccessMsg(null);
            }}
            style={{
              fontSize: fonts.sm,
              backgroundColor:
                tab === "register" ? colors.accentBg : "transparent",
              color: tab === "register" ? colors.accent : colors.textMuted,
            }}
            className="py-2 rounded-lg font-bold transition flex items-center justify-center gap-2"
          >
            <UserPlus className="h-4 w-4" />
            Sign Up
          </button>
        </div>

        {/* Alerts */}
        {(sessionMessage || errorMsg) && (
          <div className="p-3 rounded-xl border border-rose-500/40 bg-rose-500/10 text-rose-400 flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {errorMsg || sessionMessage}
            </span>
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-400 flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
            <span style={{ fontSize: fonts.xs }} className="font-semibold">
              {successMsg}
            </span>
          </div>
        )}

        {/* Auth Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === "register" && (
            <div className="space-y-1.5">
              <label
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold uppercase tracking-wider block"
              >
                Full Name
              </label>
              <div className="relative">
                <User
                  style={{ color: colors.textMuted }}
                  className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                />
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter full name"
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                    fontSize: fonts.sm,
                  }}
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
                />
              </div>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              style={{ fontSize: fonts.xs, color: colors.textSecondary }}
              className="font-bold uppercase tracking-wider block"
            >
              Email Address
            </label>
            <div className="relative">
              <Mail
                style={{ color: colors.textMuted }}
                className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2"
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@cumi.com"
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.sm,
                }}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              style={{ fontSize: fonts.xs, color: colors.textSecondary }}
              className="font-bold uppercase tracking-wider block"
            >
              Password
            </label>
            <div className="relative">
              <Lock
                style={{ color: colors.textMuted }}
                className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2"
              />
              <input
                type={showPassword ? "text" : "password"}
                required
                minLength={tab === "register" ? 6 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                style={{
                  backgroundColor: colors.bgPrimary,
                  borderColor: colors.border,
                  color: colors.textPrimary,
                  fontSize: fonts.sm,
                }}
                className="w-full pl-10 pr-10 py-2.5 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                style={{ color: colors.textMuted }}
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1 hover:opacity-80"
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          {tab === "register" && (
            <div className="space-y-1.5">
              <label
                style={{ fontSize: fonts.xs, color: colors.textSecondary }}
                className="font-bold uppercase tracking-wider block"
              >
                Role
              </label>
              <div className="relative">
                <Shield
                  style={{ color: colors.textMuted }}
                  className="h-4 w-4 absolute left-3.5 top-1/2 -translate-y-1/2"
                />
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  style={{
                    backgroundColor: colors.bgPrimary,
                    borderColor: colors.border,
                    color: colors.textPrimary,
                    fontSize: fonts.sm,
                  }}
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border outline-none focus:ring-2 focus:ring-cyan-500/40"
                >
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                      {r.note ? ` (${r.note})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            style={{
              backgroundColor: colors.accentBg,
              borderColor: colors.accent,
              color: colors.accent,
              fontSize: fonts.sm,
            }}
            className="w-full py-2.5 rounded-xl border font-bold flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50"
          >
            {tab === "login" ? (
              <>
                <LogIn className="h-4 w-4" />
                <span>{isSubmitting ? "Signing In..." : "Sign In"}</span>
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                <span>
                  {isSubmitting ? "Creating Account..." : "Create Account"}
                </span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}