import { notFound } from 'next/navigation';
import { isEventZoneId } from '@/lib/location/event-invite';
import { AcceptEventInvite } from './accept-event-invite';

export default async function EventInvitePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isEventZoneId(id)) notFound();
  return <AcceptEventInvite zoneId={id} />;
}
