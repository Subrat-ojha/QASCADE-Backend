import { Suspense } from "react";
import BugDetail from "../../../qascade/BugDetail";
import { LoadingState } from "../../../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><BugDetail /></Suspense>;
}
