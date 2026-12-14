import { render, screen } from '@testing-library/react-native';

import Index from '@/app/index';

test('shows the name and what Doorline is', async () => {
  await render(<Index />);

  expect(screen.getByText('Doorline')).toBeOnTheScreen();
  expect(screen.getByText('Event tickets & check-in')).toBeOnTheScreen();
});
