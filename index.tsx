import { Redirect } from 'expo-router';
import { Platform } from 'react-native';

export default function Index() {
  // The website opens on the landing page; the app opens on the console.
  return <Redirect href={Platform.OS === 'web' ? '/site' : '/(tabs)'} />;
}
