import React, {
  useCallback,
  useRef,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  View,
  Text,
  TextInput,
  type TextInputInstance,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  StyleProp,
  ViewStyle,
  BackHandler,
  Keyboard,
} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import { MoleculeInfo } from "../types";
import { COLORS } from "../constants/colors";
import { SuggestionItem } from "./SuggestionItem";
import { StructureControls } from "./StructureControls";
import {
  FloatingHeaderStyles,
  computeSuggestionsMaxHeight,
  getFloatingHeaderStyles,
} from "./FloatingHeader.styles";
import { StructureControlsStyles } from "./StructureControls.styles";
import { triggerImpactLight, triggerSelectionHaptic } from "../utils/haptics";
import { useAutocomplete } from "../hooks/useAutocomplete";
import { useScaleMetrics } from "../utils/scaling";
import { getMoleculeKey } from "../utils/moleculeKey";

export interface FloatingHeaderProps {
  searchInputRef?: React.RefObject<TextInputInstance | null>;
  searchText?: string;
  suggestions?: string[];
  showSuggestions?: boolean;
  isLoading: boolean;
  moleculeData: MoleculeInfo | null;
  isLandscape: boolean;
  showInfo: boolean;
  isAnimated: boolean;
  structureFormat: "3d" | "2d";
  containerStyle?: StyleProp<ViewStyle>;
  styles?: FloatingHeaderStyles & Partial<StructureControlsStyles>;
  onTextChange?: (text: string) => void;
  onFocus?: () => void;
  onCloseSuggestions?: () => void;
  disableBackHandler?: boolean;
  dismissSuggestions?: boolean;
  keyboardHeight?: number;
  keyboardTopY?: number | null;
  onSearch: (query?: string) => void;
  onSelectSuggestion?: (item: string) => void;
  onToggleAnimation: () => void;
  onSelectFormat: (format: "3d" | "2d") => void;
  onMoleculeUpdate?: (updated: MoleculeInfo) => void;
  onLayoutHeader?: (height: number) => void;
  onClear?: () => void;
  isBookmarked?: boolean;
  onToggleBookmark?: () => void;
  onOpenHistory?: () => void;
  onOpenShare?: () => void;
  onOpenDevTools?: () => void;
}

export const FloatingHeader: React.FC<FloatingHeaderProps> = React.memo(
  (props) => {
    const {
      searchInputRef,
      isLoading,
      moleculeData,
      isLandscape,
      showInfo,
      isAnimated,
      structureFormat,
      containerStyle,
      styles: passedStyles,
      onSearch,
      onSelectSuggestion,
      onCloseSuggestions,
      disableBackHandler = false,
      dismissSuggestions = false,
      keyboardHeight = 0,
      keyboardTopY = null,
      onToggleAnimation,
      onSelectFormat,
      onMoleculeUpdate,
      onLayoutHeader,
      onClear,
      isBookmarked,
      onToggleBookmark,
      onOpenHistory,
      onOpenShare,
      onOpenDevTools,
    } = props;

    const localInputRef = useRef<TextInputInstance>(null);
    const inputRef = searchInputRef || localInputRef;
    const [headerBottom, setHeaderBottom] = useState(0);

    const metrics = useScaleMetrics();
    const ownStyles = useMemo(
      () =>
        passedStyles
          ? null
          : getFloatingHeaderStyles(metrics, {
              keyboardHeight,
              keyboardTopY,
              headerBottom,
            }),
      [passedStyles, metrics, keyboardHeight, keyboardTopY, headerBottom],
    );
    const styles = passedStyles ?? ownStyles!;

    const {
      searchText: internalSearchText,
      setSearchText: setInternalSearchText,
      suggestions: internalSuggestions,
      showSuggestions: internalShowSuggestions,
      setShowSuggestions: setInternalShowSuggestions,
      handleTextChange: handleInternalTextChange,
      clearSuggestions: clearInternalSuggestions,
    } = useAutocomplete();
    const isControlled = props.searchText !== undefined;
    const searchText = isControlled ? props.searchText! : internalSearchText;
    const suggestions =
      props.suggestions !== undefined ? props.suggestions : internalSuggestions;
    const showSuggestions =
      props.showSuggestions !== undefined
        ? props.showSuggestions
        : internalShowSuggestions;
    const onTextChange = props.onTextChange || handleInternalTextChange;
    const handleDefaultFocus = useCallback(() => {
      setInternalShowSuggestions(true);
    }, [setInternalShowSuggestions]);
    const onFocus = props.onFocus ?? handleDefaultFocus;

    const lastMoleculeKeyRef = useRef<string | null>(null);
    const currentKey = getMoleculeKey(moleculeData);

    useEffect(() => {
      if (isControlled) return;
      if (currentKey === null && isLoading) return;
      if (currentKey !== lastMoleculeKeyRef.current) {
        lastMoleculeKeyRef.current = currentKey;
        setInternalSearchText(moleculeData?.name || "");
        clearInternalSuggestions();
      }
    }, [
      currentKey,
      moleculeData?.name,
      isControlled,
      isLoading,
      setInternalSearchText,
      clearInternalSuggestions,
    ]);

    useEffect(() => {
      if (!isControlled && dismissSuggestions) {
        clearInternalSuggestions();
      }
    }, [isControlled, dismissSuggestions, clearInternalSuggestions]);

    const isSuggestionsDropdownVisible =
      showSuggestions && suggestions.length > 0;

    useEffect(() => {
      if (!isSuggestionsDropdownVisible || disableBackHandler) return;
      const backHandler = BackHandler.addEventListener(
        "hardwareBackPress",
        () => {
          if (isControlled) {
            if (onCloseSuggestions) {
              onCloseSuggestions();
              return true;
            }
            return false;
          }
          clearInternalSuggestions();
          return true;
        },
      );
      return () => backHandler.remove();
    }, [
      isSuggestionsDropdownVisible,
      disableBackHandler,
      isControlled,
      onCloseSuggestions,
      clearInternalSuggestions,
    ]);

    const handleSelectSuggestion = useCallback(
      (item: string) => {
        inputRef.current?.blur();
        Keyboard.dismiss();
        if (!isControlled) {
          setInternalSearchText(item);
          clearInternalSuggestions();
        }
        if (onSelectSuggestion) {
          onSelectSuggestion(item);
        } else {
          onSearch(item);
        }
      },
      [
        inputRef,
        isControlled,
        setInternalSearchText,
        clearInternalSuggestions,
        onSelectSuggestion,
        onSearch,
      ],
    );

    const handleSubmitSearch = useCallback(() => {
      inputRef.current?.blur();
      Keyboard.dismiss();
      if (!isControlled) {
        clearInternalSuggestions();
      }
      onSearch(searchText.trim() || undefined);
    }, [
      inputRef,
      isControlled,
      clearInternalSuggestions,
      onSearch,
      searchText,
    ]);

    const handleClear = useCallback(() => {
      if (!isControlled) {
        setInternalSearchText("");
        clearInternalSuggestions();
      }
      onClear?.();
    }, [
      isControlled,
      setInternalSearchText,
      clearInternalSuggestions,
      onClear,
    ]);

    const renderSuggestionItem = useCallback(
      ({ item }: { item: string }) => (
        <SuggestionItem item={item} onSelect={handleSelectSuggestion} />
      ),
      [handleSelectSuggestion],
    );

    const { width, height } = metrics;
    const isTablet = Math.min(width, height) >= 600;
    const suggestionsMaxHeight = useMemo(
      () =>
        computeSuggestionsMaxHeight({
          height,
          isLandscape,
          insets: metrics.insets,
          scaleSize: metrics.scaleSize,
          keyboardHeight,
          keyboardTopY,
          headerBottom,
        }),
      [
        height,
        metrics.insets,
        metrics.scaleSize,
        isLandscape,
        keyboardHeight,
        keyboardTopY,
        headerBottom,
      ],
    );

    const actionIconSize = isLandscape && !isTablet ? 18 : 20;
    const actionButtonStyle = isLandscape
      ? [styles.headerIconButton, styles.headerIconButtonLandscape]
      : styles.headerIconButton;

    const renderActionButtons = () => (
      <>
        {moleculeData && onToggleBookmark && (
          <TouchableOpacity
            testID="header-bookmark-button"
            accessibilityRole="button"
            accessibilityLabel={
              isBookmarked
                ? `Remove ${moleculeData.name} from bookmarks`
                : `Bookmark ${moleculeData.name}`
            }
            style={[
              actionButtonStyle,
              isBookmarked && styles.headerIconButtonActive,
            ]}
            onPress={() => {
              triggerImpactLight();
              onToggleBookmark();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name={isBookmarked ? "bookmark" : "bookmark-outline"}
              size={actionIconSize}
              color={isBookmarked ? COLORS.warning : COLORS.textSecondary}
            />
          </TouchableOpacity>
        )}

        {moleculeData && onOpenShare && (
          <TouchableOpacity
            testID={
              isLandscape
                ? "header-share-button-landscape"
                : "header-share-button"
            }
            accessibilityRole="button"
            accessibilityLabel={`Share ${moleculeData.name}`}
            style={actionButtonStyle}
            onPress={() => {
              triggerImpactLight();
              onOpenShare();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="share-social-outline"
              size={actionIconSize}
              color={COLORS.textSecondary}
            />
          </TouchableOpacity>
        )}

        {onOpenHistory && (
          <TouchableOpacity
            testID="header-history-button"
            accessibilityRole="button"
            accessibilityLabel="Open search history and bookmarks"
            style={actionButtonStyle}
            onPress={() => {
              triggerImpactLight();
              onOpenHistory();
            }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons
              name="time-outline"
              size={actionIconSize}
              color={COLORS.textSecondary}
            />
          </TouchableOpacity>
        )}
      </>
    );

    return (
      <View
        style={[styles.floatingHeaderContainer, containerStyle]}
        pointerEvents="box-none"
      >
        <View style={styles.header} pointerEvents="box-none">
          <View
            pointerEvents="box-none"
            onLayout={(e) => {
              const { y, height: measuredHeight } = e.nativeEvent.layout;
              const nextBottom = Math.round(y + measuredHeight);
              setHeaderBottom(nextBottom);
              onLayoutHeader?.(nextBottom);
            }}
          >
            <View
              style={[
                styles.headerIsland,
                isLandscape && styles.headerIslandLandscape,
              ]}
            >
              {!isLandscape && (
                <View style={styles.titleRow}>
                  <TouchableOpacity
                    testID="header-moluxis-home-button"
                    onPress={() => {
                      triggerImpactLight();
                      handleClear();
                    }}
                    onLongPress={
                      onOpenDevTools
                        ? () => {
                            triggerImpactLight();
                            onOpenDevTools();
                          }
                        : undefined
                    }
                    delayLongPress={800}
                    disabled={!onClear && !onOpenDevTools}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityLabel="Moluxis Home"
                  >
                    <Text allowFontScaling={false} style={styles.title}>
                      Moluxis
                    </Text>
                  </TouchableOpacity>

                  <View style={styles.headerTopActions}>
                    {renderActionButtons()}
                  </View>
                </View>
              )}
              <View
                style={[
                  styles.searchRow,
                  isLandscape && styles.searchRowLandscape,
                ]}
              >
                <View style={styles.inputWrapper}>
                  <TextInput
                    ref={inputRef}
                    allowFontScaling={false}
                    style={[
                      styles.input,
                      isLandscape && styles.inputLandscape,
                      Boolean(searchText || moleculeData) &&
                        styles.inputWithClear,
                    ]}
                    placeholder="Search by name or formula"
                    placeholderTextColor={COLORS.textSecondary}
                    value={searchText}
                    onChangeText={onTextChange}
                    onFocus={onFocus}
                    disableFullscreenUI={true}
                    returnKeyType="search"
                    onSubmitEditing={() => {
                      triggerSelectionHaptic();
                      handleSubmitSearch();
                    }}
                    keyboardAppearance="dark"
                  />
                  {Boolean(searchText || moleculeData) && onClear && (
                    <TouchableOpacity
                      testID="clear-search-button"
                      accessibilityRole="button"
                      accessibilityLabel="Clear and back to showcase"
                      style={styles.clearButton}
                      onPress={() => {
                        triggerImpactLight();
                        handleClear();
                      }}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    >
                      <Ionicons
                        name="close-circle"
                        size={20}
                        color={COLORS.textSecondary}
                      />
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity
                  style={[
                    styles.button,
                    isLandscape && styles.buttonLandscape,
                    isLoading && styles.buttonDisabled,
                  ]}
                  onPress={() => {
                    triggerSelectionHaptic();
                    handleSubmitSearch();
                  }}
                  onLongPress={
                    isLandscape && onOpenDevTools
                      ? () => {
                          triggerImpactLight();
                          onOpenDevTools();
                        }
                      : undefined
                  }
                  delayLongPress={1000}
                  disabled={isLoading}
                >
                  {isLoading ? (
                    <ActivityIndicator
                      color={COLORS.textPrimary}
                      size="small"
                    />
                  ) : (
                    <Ionicons
                      name="search"
                      size={20}
                      color={COLORS.textPrimary}
                    />
                  )}
                </TouchableOpacity>

                {isLandscape && renderActionButtons()}
              </View>
            </View>

            {/* In PORTRAIT: controls row BELOW the island */}
            {!isLandscape &&
              moleculeData &&
              !isLoading &&
              !isSuggestionsDropdownVisible && (
                <View
                  testID="floating-header-controls-row"
                  style={styles.controlsRow}
                  pointerEvents={showInfo ? "none" : "auto"}
                >
                  <StructureControls
                    moleculeData={moleculeData}
                    isAnimated={isAnimated}
                    structureFormat={structureFormat}
                    onToggleAnimation={onToggleAnimation}
                    onSelectFormat={onSelectFormat}
                    onMoleculeUpdate={onMoleculeUpdate}
                    styles={
                      passedStyles && "toggleContainer" in passedStyles
                        ? (passedStyles as any)
                        : undefined
                    }
                  />
                </View>
              )}
          </View>

          {/* Autocomplete Dropdown */}
          {isSuggestionsDropdownVisible && (
            <View
              style={[
                styles.suggestionsContainer,
                isLandscape && styles.suggestionsContainerLandscape,
              ]}
            >
              <FlatList
                data={suggestions}
                keyExtractor={(item, index) => `${item}-${index}`}
                renderItem={renderSuggestionItem}
                keyboardShouldPersistTaps="handled"
                style={[
                  styles.suggestionsList,
                  { maxHeight: suggestionsMaxHeight },
                ]}
              />
            </View>
          )}
        </View>
      </View>
    );
  },
);

FloatingHeader.displayName = "FloatingHeader";
