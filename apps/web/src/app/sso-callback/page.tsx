import { redirect } from "next/navigation";

// Clerk's old Google sign-in landed here. Rendrr logs in through Supabase now (Google comes back to /auth/callback),
// so an old link goes to the login page.
export default function SsoCallback() {
  redirect("/login");
}
