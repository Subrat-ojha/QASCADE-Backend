import { Suspense } from "react";
import LiveWorkspace from "../../qascade/LiveWorkspace";
import { LoadingState } from "../../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><LiveWorkspace /></Suspense>;
}
