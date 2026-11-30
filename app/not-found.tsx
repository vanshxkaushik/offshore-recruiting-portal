import Link from "next/link";
import { signOut } from "./sign-in/actions";

export default function NotFound() {
  return <main className="unavailable-page"><div className="panel">
    <h1>Workspace unavailable</h1>
    <p>Check the link or return to a workspace assigned to your account.</p>
    <div className="button-row"><Link className="button primary" href="/">My workspace</Link><form action={signOut}><button className="button secondary" type="submit">Sign out</button></form></div>
  </div></main>;
}
