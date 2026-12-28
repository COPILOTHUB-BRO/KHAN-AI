import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Ellipse,
  G,
  Line,
  RadialGradient,
  Stop,
} from "react-native-svg";

import { colors, holo, stateAccent } from "@/constants/theme";
import type { OrbState } from "@/lib/types";

const AnimatedSvg = Animated.createAnimatedComponent(Svg);
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Speed of each animation layer for every assistant state. */
const STATE_SPEED: Record<OrbState, number> = {
  idle: 1,
  listening: 1.6,
  thinking: 2.1,
  executing: 1.8,
  speaking: 1.3,
  error: 0.6,
};

const PARTICLES = 7;

export function Orb({
  state,
  size = 190,
  active = false,
}: {
  state: OrbState;
  size?: number;
  active?: boolean;
}) {
  const pulse = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  const counterSweep = useRef(new Animated.Value(0)).current;
  const tilt = useRef(new Animated.Value(0)).current;
  const wave = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;

  const accent = stateAccent(state);
  const speed = STATE_SPEED[state] ?? 1;
  const dim = state === "idle" && !active;

  // Breathing core.
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: state === "idle" ? 2400 : 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: state === "idle" ? 2400 : 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, state]);

  // Clockwise ring.
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(sweep, {
        toValue: 1,
        duration: 4200 / speed,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [sweep, speed]);

  // Counter-clockwise ring.
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(counterSweep, {
        toValue: 1,
        duration: 6500 / speed,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [counterSweep, speed]);

  // Gyroscope tilt: the ellipse leans and flattens like a real hologram.
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(tilt, {
          toValue: 1,
          duration: 2600 / speed,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(tilt, {
          toValue: 0,
          duration: 2600 / speed,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [tilt, speed]);

  // Listening wave rings.
  useEffect(() => {
    if (state !== "listening") {
      wave.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.timing(wave, {
        toValue: 1,
        duration: 1600,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [state, wave]);

  // Error jitter.
  useEffect(() => {
    if (state !== "error") {
      shake.setValue(0);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shake, {
          toValue: 1,
          duration: 90,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
        Animated.timing(shake, {
          toValue: 0,
          duration: 90,
          easing: Easing.linear,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [state, shake]);

  const c = size / 2;
  const spin = sweep.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const spinBack = counterSweep.interpolate({ inputRange: [0, 1], outputRange: ["360deg", "0deg"] });
  const haloScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.14] });
  const coreScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.06] });
  const tiltScaleY = tilt.interpolate({ inputRange: [0, 1], outputRange: [0.22, 0.75] });
  const tiltRotate = tilt.interpolate({ inputRange: [0, 1], outputRange: ["-22deg", "22deg"] });
  const waveScale = wave.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.5] });
  const waveOpacity = wave.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] });
  const jitterX = shake.interpolate({ inputRange: [0, 1], outputRange: [0, 2.5] });

  const particles = useMemo(
    () =>
      Array.from({ length: PARTICLES }, (_, i) => {
        const angle = (i / PARTICLES) * Math.PI * 2;
        const radius = c - 30;
        return {
          x: c + Math.cos(angle) * radius,
          y: c + Math.sin(angle) * radius,
          r: 1.6 + (i % 3) * 0.7,
          color: holo[i % holo.length],
        };
      }),
    [c],
  );

  return (
    <View style={[styles.wrap, { width: size, height: size }]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { transform: [{ translateX: jitterX }] },
        ]}
        pointerEvents="none"
      >
        {/* outer halo */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ scale: haloScale }] }]}
        >
          <Circle cx={c} cy={c} r={c - 26} fill={accent} opacity={dim ? 0.05 : 0.12} />
        </AnimatedSvg>

        {/* listening wave rings */}
        {state === "listening" ? (
          <>
            <AnimatedSvg
              width={size}
              height={size}
              style={[StyleSheet.absoluteFill, { transform: [{ scale: waveScale }] }]}
            >
              <AnimatedCircle
                cx={c}
                cy={c}
                r={c - 20}
                stroke={colors.warn}
                strokeWidth={1.2}
                fill="none"
                opacity={waveOpacity}
              />
            </AnimatedSvg>
            <AnimatedSvg
              width={size}
              height={size}
              style={[StyleSheet.absoluteFill, { transform: [{ scale: waveScale }] }]}
            >
              <AnimatedCircle
                cx={c}
                cy={c}
                r={c - 34}
                stroke={colors.warn}
                strokeWidth={1}
                fill="none"
                opacity={waveOpacity}
              />
            </AnimatedSvg>
          </>
        ) : null}

        {/* clockwise dashed ring */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: spin }] }]}
        >
          <Circle
            cx={c}
            cy={c}
            r={c - 6}
            stroke={accent}
            strokeOpacity={dim ? 0.2 : 0.55}
            strokeWidth={1}
            strokeDasharray="2 12"
            fill="none"
            strokeLinecap="round"
          />
        </AnimatedSvg>

        {/* counter-clockwise dashed ring */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: spinBack }] }]}
        >
          <Circle
            cx={c}
            cy={c}
            r={c - 16}
            stroke={colors.purple}
            strokeOpacity={dim ? 0.16 : 0.45}
            strokeWidth={1}
            strokeDasharray="18 26"
            fill="none"
          />
        </AnimatedSvg>

        {/* gyroscope ellipse */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[
            StyleSheet.absoluteFill,
            { transform: [{ scaleY: tiltScaleY }, { rotate: tiltRotate }] },
          ]}
        >
          <G>
            <Ellipse
              cx={c}
              cy={c}
              rx={c - 22}
              ry={c - 22}
              stroke={colors.cyan}
              strokeOpacity={dim ? 0.2 : 0.5}
              strokeWidth={1.1}
              fill="none"
            />
          </G>
        </AnimatedSvg>

        {/* orbiting particles */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: spin }] }]}
        >
          {particles.map((p, i) => (
            <Circle
              key={`p${i}`}
              cx={p.x}
              cy={p.y}
              r={p.r}
              fill={p.color}
              opacity={dim ? 0.35 : 0.95}
            />
          ))}
        </AnimatedSvg>

        {/* sweep needle */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ rotate: spin }] }]}
        >
          <Line
            x1={c}
            y1={c}
            x2={c}
            y2={c - (c - 12)}
            stroke={accent}
            strokeWidth={1.4}
            strokeOpacity={dim ? 0.35 : 0.8}
          />
        </AnimatedSvg>

        {/* core */}
        <AnimatedSvg
          width={size}
          height={size}
          style={[StyleSheet.absoluteFill, { transform: [{ scale: coreScale }] }]}
        >
          <Defs>
            <RadialGradient id="khanCore" cx="36%" cy="30%" r="76%">
              <Stop offset="0" stopColor="#ffffff" stopOpacity={0.98} />
              <Stop offset="0.3" stopColor={accent} stopOpacity={0.9} />
              <Stop offset="0.72" stopColor={colors.purple} stopOpacity={0.45} />
              <Stop offset="1" stopColor="#05070c" stopOpacity={0.95} />
            </RadialGradient>
          </Defs>
          <Circle cx={c} cy={c} r={c - 46} fill="url(#khanCore)" />
          <Circle
            cx={c}
            cy={c}
            r={c - 46}
            stroke={accent}
            strokeOpacity={dim ? 0.25 : 0.6}
            strokeWidth={1}
            fill="none"
          />
          <Circle cx={c - 8} cy={c - 10} r={3.2} fill="#ffffff" opacity={0.9} />
        </AnimatedSvg>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", justifyContent: "center" },
});
