import { useNavigate } from "react-router-dom";
import { Compass } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/Feedback";

export default function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <EmptyState
      className="h-full"
      icon={Compass}
      title="Page not found"
      action={
        <Button variant="primary" onClick={() => navigate("/")}>
          Go to AI Chat
        </Button>
      }
    />
  );
}
