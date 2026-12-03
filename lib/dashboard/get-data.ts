import "server-only"
import { cache } from "react"
import { requireContext } from "@/lib/server/context"
import { loadDashboard } from "./load"

/** Signed-in context, once per request. */
export const getRequestContext = cache(requireContext)

/** Dashboard data, once per request (layout and page share it). */
export const getDashboardData = cache(async () => loadDashboard(await getRequestContext()))
