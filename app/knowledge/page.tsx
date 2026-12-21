import { Suspense } from "react";
import Knowledge from "../qascade/Knowledge";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Knowledge /></Suspense>;
}
