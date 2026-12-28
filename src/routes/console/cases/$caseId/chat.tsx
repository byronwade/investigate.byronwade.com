import { createFileRoute } from '@tanstack/react-router';
import { ChatPage } from '#/features/console/chat/chat-page';
import { getCase } from '#/features/console/data/getters';
import chatCss from '#/features/console/styles/chat.css?url';

export const Route = createFileRoute('/console/cases/$caseId/chat')({
  component: ChatRoute,
  head: () => ({
    meta: [{ title: 'Case chat · Investigation Console' }],
    links: [{ rel: 'stylesheet', href: chatCss }],
  }),
});

function ChatRoute() {
  const { caseId } = Route.useParams();
  const record = getCase(caseId);
  return record ? <ChatPage key={caseId} caseRecord={record} /> : null;
}
