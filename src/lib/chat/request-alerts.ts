export type ConnectionRequestAlert = {
  request_id: string;
  alert_number: number;
};

export function connectionRequestAlertCopy({ alert_number: number, request_id: requestId }: ConnectionRequestAlert) {
  if (number !== 1 && number !== 2 && number !== 3) return null;
  return {
    id: `incoming-request:${requestId}:${number}`,
    title: number === 1 ? 'New connection request' : 'Connection request reminder',
    body: number === 1 ? 'You received a connection request.' : 'A connection request is still waiting for your response.',
  };
}
