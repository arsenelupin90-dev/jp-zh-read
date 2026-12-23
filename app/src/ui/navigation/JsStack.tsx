import React, { useEffect } from 'react';
import {
  BackHandler,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import {
  createNavigatorFactory,
  StackActions,
  StackRouter,
  useNavigationBuilder,
  type DefaultNavigatorOptions,
  type EventMapBase,
  type ParamListBase,
  type StackNavigationState,
  type StackRouterOptions,
} from '@react-navigation/native';
import { withLayoutContext } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export interface JsStackNavigationOptions {
  title?: string;
  headerShown?: boolean;
  headerStyle?: {
    backgroundColor?: string;
  };
  headerTintColor?: string;
  headerShadowVisible?: boolean;
  headerTitleStyle?: StyleProp<TextStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  headerRight?: (props: { tintColor?: string }) => React.ReactNode;
}

type JsStackNavigationEventMap = EventMapBase;

type JsStackNavigatorProps = DefaultNavigatorOptions<
  ParamListBase,
  string | undefined,
  StackNavigationState<ParamListBase>,
  JsStackNavigationOptions,
  JsStackNavigationEventMap,
  unknown
> &
  StackRouterOptions;

function JsStackNavigator({
  id,
  initialRouteName,
  children,
  screenOptions,
  screenLayout,
}: JsStackNavigatorProps) {
  const { state, descriptors, navigation, NavigationContent } =
    useNavigationBuilder<
      StackNavigationState<ParamListBase>,
      StackRouterOptions,
      Record<string, (...args: any[]) => void>,
      JsStackNavigationOptions,
      JsStackNavigationEventMap
    >(StackRouter, {
      id,
      initialRouteName,
      children,
      screenOptions,
      screenLayout,
    });

  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (state.index > 0) {
        navigation.dispatch(StackActions.pop());
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [navigation, state.index]);

  const handleGoBack = () => {
    if (state.index > 0) {
      navigation.dispatch(StackActions.pop());
    }
  };

  return (
    <NavigationContent>
      <View style={styles.root}>
        {state.routes.map((route, idx) => {
          const isFocused = idx === state.index;
          const descriptor = descriptors[route.key];
          const options = descriptor.options ?? {};
          const showHeader = options.headerShown !== false;
          const bgColor = options.headerStyle?.backgroundColor ?? '#FFFFFF';
          const tintColor = options.headerTintColor ?? '#1B1D21';
          const title = options.title ?? route.name;

          return (
            <View
              key={route.key}
              style={[
                styles.screenContainer,
                options.contentStyle,
                isFocused ? styles.visible : styles.hidden,
              ]}
            >
              {showHeader ? (
                <View
                  style={[
                    styles.header,
                    {
                      backgroundColor: bgColor,
                      paddingTop: insets.top,
                      height: 56 + insets.top,
                      borderBottomWidth: options.headerShadowVisible
                        ? StyleSheet.hairlineWidth
                        : 0,
                      borderBottomColor: 'rgba(0, 0, 0, 0.12)',
                    },
                  ]}
                >
                  <View style={styles.headerSideLeft}>
                    {idx > 0 ? (
                      <TouchableOpacity
                        activeOpacity={0.7}
                        onPress={handleGoBack}
                        style={styles.backBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        accessibilityLabel="Quay lại"
                      >
                        <Ionicons
                          name="chevron-back"
                          size={26}
                          color={tintColor}
                        />
                      </TouchableOpacity>
                    ) : null}
                  </View>

                  <Text
                    numberOfLines={1}
                    style={[
                      styles.headerTitle,
                      { color: tintColor },
                      options.headerTitleStyle,
                    ]}
                  >
                    {title}
                  </Text>

                  <View style={styles.headerSideRight}>
                    {options.headerRight
                      ? options.headerRight({ tintColor })
                      : null}
                  </View>
                </View>
              ) : null}

              <View style={styles.body}>{descriptor.render()}</View>
            </View>
          );
        })}
      </View>
    </NavigationContent>
  );
}

const createJsStackNavigator = createNavigatorFactory(JsStackNavigator);

const JsStackBase = createJsStackNavigator().Navigator;

export const JsStack = withLayoutContext<
  JsStackNavigationOptions,
  typeof JsStackBase,
  StackNavigationState<ParamListBase>,
  JsStackNavigationEventMap
>(JsStackBase);

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  screenContainer: {
    flex: 1,
  },
  visible: {
    display: 'flex',
  },
  hidden: {
    display: 'none',
  },
  body: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerSideLeft: {
    minWidth: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  headerSideRight: {
    minWidth: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
    paddingRight: 4,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    paddingHorizontal: 4,
  },
});
