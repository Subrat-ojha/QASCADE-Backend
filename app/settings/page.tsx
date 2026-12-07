import { Suspense } from "react";
import Settings from "../qascade/Settings";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Settings /></Suspense>;
}
