import { Suspense } from "react";
import ChangeImpact from "../qascade/ChangeImpact";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><ChangeImpact /></Suspense>;
}
