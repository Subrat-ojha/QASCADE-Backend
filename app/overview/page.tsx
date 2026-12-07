import { Suspense } from "react";
import Overview from "../qascade/Overview";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Overview /></Suspense>;
}
