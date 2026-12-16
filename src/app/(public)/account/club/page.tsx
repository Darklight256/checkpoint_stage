import {Club} from "@/components/v2/Club"
import {requireCustomerPage} from "@/lib/customer-auth"
export default async function ClubPage(){await requireCustomerPage("/account/club");return <Club/>}
