// The parts of react-native-reanimated the screens use, without animation, for tests. View is
// exported both ways, because a module filled in with these has no __esModule mark, so its default
// import is the module itself.
import { View } from 'react-native';

const animation = { delay: () => animation, duration: () => animation };

export default { View };
export { View };
export const FadeInDown = animation;
export const FadeInUp = animation;
