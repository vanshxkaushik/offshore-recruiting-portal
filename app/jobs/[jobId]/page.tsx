import { notFound, redirect } from "next/navigation";
import { getSession } from "../../../lib/session";
import { Portal } from "../../portal";

export default async function JobPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const session = await getSession();
  if (!session) redirect("/sign-in");
  const workspace = await session.read(jobId);
  if (!workspace) notFound();
  return <Portal key={workspace.job.id} workspace={workspace} />;
}
