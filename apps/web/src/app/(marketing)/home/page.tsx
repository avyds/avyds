import { redirect } from "next/navigation";

// Backward compatibility: /home is now the site root (/).
export default function HomeRedirect() {
  redirect("/");
}
