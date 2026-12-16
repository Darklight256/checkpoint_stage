import {Center} from "@/components/v2/Center"
import {requireManager} from "@/lib/auth"
export default async function CenterPage(){await requireManager();return <Center/>}
