import React, { forwardRef, useImperativeHandle, useLayoutEffect, useRef } from 'react';
import { Platform, StyleSheet, TextInput, TextInputProps } from 'react-native';

interface Props extends TextInputProps {
  /** Return sends: Enter on a computer keyboard, and the return key when `returnSends`. */
  onSend?: () => void;
  returnSends?: boolean;
}

const WEB = Platform.OS === 'web';
const MAX_HEIGHT = 112;
/** A mouse or trackpad means a real keyboard, where Enter should send. */
const hasKeyboard = () => WEB && typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: fine)').matches;

/**
 * The one message box used by every chat and comment field: one line tall until
 * there is more to show, then it grows to about five.
 */
const ChatInput = forwardRef<TextInput, Props>(function ChatInput(
  { style, value, onSend, returnSends, onKeyPress, ...props }, ref,
) {
  const inner = useRef<TextInput>(null);
  useImperativeHandle(ref, () => inner.current as TextInput);

  // A phone's text box grows by itself; a browser's has to be measured.
  useLayoutEffect(() => {
    const element = inner.current as any;
    if (!WEB || !element?.style) return;
    element.style.height = '0px';
    element.style.height = `${Math.min(element.scrollHeight, MAX_HEIGHT)}px`;
  }, [value]);

  return (
    <TextInput
      ref={inner}
      multiline
      // A browser's text area is two lines tall unless told otherwise.
      {...(WEB ? ({ rows: 1 } as object) : null)}
      value={value}
      submitBehavior={returnSends ? 'submit' : undefined}
      returnKeyType={returnSends ? 'send' : undefined}
      onSubmitEditing={returnSends && !hasKeyboard() ? onSend : undefined}
      onKeyPress={(event: any) => {
        onKeyPress?.(event);
        const native = event.nativeEvent;
        if (onSend && hasKeyboard() && native.key === 'Enter' && !native.shiftKey && !native.isComposing) {
          event.preventDefault();
          onSend();
        }
      }}
      {...props}
      style={[style, styles.size, WEB && (webOnly as object)]}
    />
  );
});

export default ChatInput;

const styles = StyleSheet.create({
  size: {
    minHeight: 36, maxHeight: MAX_HEIGHT, fontSize: 15, lineHeight: 20,
    paddingTop: 8, paddingBottom: 8, paddingHorizontal: 12, textAlignVertical: 'center',
  },
});
// Browser-only properties, so no focus ring or drag handle on the box.
const webOnly: any = { outlineStyle: 'none', resize: 'none', overflow: 'auto' };
