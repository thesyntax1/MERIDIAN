import type { Metadata } from "next";
import { AccountPage } from "@/components/account";

export const metadata: Metadata = { title: "Özel çalışma alanı" };
export default function Page() { return <AccountPage />; }
