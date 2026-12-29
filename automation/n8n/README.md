# n8n connections

n8n sits between the AI and the apps. When you approve a booking or order, the
API hands it to the **Guranda connections** workflow with a one-time ticket. The
workflow performs the approved action, then the steps connected to it:

| Approved         | Then                                        |
|------------------|---------------------------------------------|
| Flight           | calendar, offer a ride to the airport       |
| Stay             | calendar, offer a ride                      |
| Rental car       | calendar (pick-up)                          |
| Doctor           | calendar, offer a ride                      |
| Movie / concert / event tickets | calendar, offer a ride       |
| Ride, shop order, food order, medicine | nothing yet           |

The API still performs every action and keeps the money rules. n8n cannot book
anything that was not approved: a ticket only works for its own run. If n8n is
off, the action and the calendar entry still happen.

## Run it locally

`apps/api/.env` needs `N8N_GATEWAY_KEY` (any long random string) and

    N8N_CONNECTIONS_WEBHOOK_URL=http://localhost:5678/webhook/guranda-connections

Then, from the repository root:

```powershell
docker compose --env-file apps/api/.env up -d n8n
docker cp automation/n8n/guranda-connections.json mxit2_n8n:/tmp/
docker exec mxit2_n8n n8n import:workflow --input=/tmp/guranda-connections.json
docker exec mxit2_n8n n8n publish:workflow --id=gurandaConnections1
docker restart mxit2_n8n
```

The editor is at http://localhost:5678. It asks you to create an owner account
the first time. After editing the workflow there, export it back into this file
so the change is not lost with the container.

## On the server

`deploy/vps` runs n8n next to the API, pinned to the version this was tested
with. It has no public address, generates its own shared key on first start, and
loads the workflow from this folder each time it starts, so **change the workflow
here, not in the server's editor**. To check the whole round trip:

    https://srv2281073.hstgr.cloud/connections/health
