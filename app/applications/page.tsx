import { Suspense } from "react";
import Applications from "../qascade/Applications";
import { LoadingState } from "../qascade/components/ui/Feedback";

export default function Page() {
  return <Suspense fallback={<LoadingState />}><Applications /></Suspense>;
}
