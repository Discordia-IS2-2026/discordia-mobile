// Uses the installed RN Yoga implementation, not DOM layout or a JS reimplementation.
// Run via: node --test scripts/messageAttachmentsYoga.test.mjs
#include <yoga/Yoga.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

struct Bounds { float width; float height; };
struct Tile { YGNodeRef pressable; std::vector<YGNodeRef> absolute; };

static YGNodeRef child(YGConfigRef config, YGNodeRef parent) {
  auto node = YGNodeNewWithConfig(config);
  YGNodeInsertChild(parent, node, YGNodeGetChildCount(parent));
  return node;
}

static YGNodeRef fill(YGConfigRef config, YGNodeRef parent) {
  auto node = child(config, parent);
  YGNodeStyleSetPositionType(node, YGPositionTypeAbsolute);
  for (auto edge : {YGEdgeLeft, YGEdgeTop, YGEdgeRight, YGEdgeBottom})
    YGNodeStyleSetPosition(node, edge, 0);
  return node;
}

static Tile tile(YGConfigRef config, YGNodeRef list, Bounds bounds) {
  Tile result{child(config, list), {}};
  YGNodeStyleSetWidth(result.pressable, bounds.width);
  YGNodeStyleSetMaxWidthPercent(result.pressable, 100);
  YGNodeStyleSetAspectRatio(result.pressable, bounds.width / bounds.height);
  YGNodeStyleSetOverflow(result.pressable, YGOverflowHidden);
  auto wrapper = fill(config, result.pressable);
  auto loader = fill(config, wrapper);
  result.absolute = {wrapper, loader, fill(config, loader), fill(config, loader)};
  // Last node represents the loading/error overlay; both share the same bounds.
  return result;
}

static void positive(YGNodeRef node, const char* scope, int index) {
  const float width = YGNodeLayoutGetWidth(node);
  const float height = YGNodeLayoutGetHeight(node);
  if (!std::isfinite(width) || !std::isfinite(height) || width <= 0 || height <= 0) {
    std::fprintf(stderr, "%s tile %d has non-positive bounds %.2fx%.2f\n", scope, index, width, height);
    std::exit(1);
  }
}

static void control() {
  auto config = YGConfigNew();
  YGConfigSetErrata(config, YGErrataAll); // Fabric's installed default.
  auto root = YGNodeNewWithConfig(config);
  YGNodeStyleSetWidth(root, 314);
  auto list = child(config, root);
  YGNodeStyleSetFlexDirection(list, YGFlexDirectionRow);
  YGNodeStyleSetFlexWrap(list, YGWrapWrap);
  auto image = tile(config, list, {240, 160});
  YGNodeCalculateLayout(root, YGUndefined, YGUndefined, YGDirectionLTR);
  if (YGNodeLayoutGetHeight(list) != 160 || YGNodeLayoutGetHeight(image.pressable) != 0) {
    std::fputs("Control no longer reproduces; reassess this regression after the Yoga upgrade.\n", stderr);
    std::exit(1);
  }
  std::puts("Control reproduced: row=314x160 tile=240x0");
  YGNodeFreeRecursive(root);
  YGConfigFree(config);
}

static void verify(const char* scope, float screenWidth, const std::vector<Bounds>& bounds, YGAlign align) {
  const bool dm = std::strcmp(scope, "channel") != 0;
  const bool own = std::strcmp(scope, "dm-own") == 0;
  auto config = YGConfigNew();
  YGConfigSetErrata(config, YGErrataAll);
  YGConfigSetPointScaleFactor(config, 3);
  auto root = YGNodeNewWithConfig(config);
  YGNodeStyleSetWidth(root, screenWidth);
  YGNodeStyleSetPadding(root, YGEdgeHorizontal, 18);
  auto cell = child(config, root);
  YGNodeStyleSetFlexDirection(cell, YGFlexDirectionColumn);
  auto row = child(config, cell);
  YGNodeStyleSetFlexDirection(row, YGFlexDirectionRow);
  YGNodeStyleSetAlignItems(row, dm ? YGAlignFlexEnd : YGAlignFlexStart);
  if (own) YGNodeStyleSetJustifyContent(row, YGJustifyFlexEnd);
  if (!own) {
    auto avatar = child(config, row);
    YGNodeStyleSetWidth(avatar, 32);
    YGNodeStyleSetHeight(avatar, 32);
    YGNodeStyleSetMargin(avatar, YGEdgeRight, dm ? 8 : 12);
  }
  auto body = child(config, row);
  if (dm) YGNodeStyleSetMaxWidthPercent(body, 80);
  else YGNodeStyleSetFlex(body, 1);
  if (own) YGNodeStyleSetAlignItems(body, YGAlignFlexEnd);
  auto bubble = dm ? child(config, body) : body;
  if (dm) {
    YGNodeStyleSetPadding(bubble, YGEdgeHorizontal, 12);
    YGNodeStyleSetPadding(bubble, YGEdgeTop, 10);
    YGNodeStyleSetPadding(bubble, YGEdgeBottom, 8);
  }
  auto list = child(config, bubble);
  YGNodeStyleSetFlexDirection(list, YGFlexDirectionRow);
  YGNodeStyleSetFlexWrap(list, YGWrapWrap);
  YGNodeStyleSetAlignItems(list, align);
  YGNodeStyleSetGap(list, YGGutterAll, 4);
  std::vector<Tile> tiles;
  for (const auto& value : bounds) tiles.push_back(tile(config, list, value));
  YGNodeCalculateLayout(root, YGUndefined, YGUndefined, YGDirectionLTR);
  for (auto node : {root, cell, row, body, bubble, list}) positive(node, scope, -1);
  for (size_t index = 0; index < tiles.size(); ++index) {
    const auto& value = tiles[index];
    positive(value.pressable, scope, index);
    const float width = YGNodeLayoutGetWidth(value.pressable);
    const float height = YGNodeLayoutGetHeight(value.pressable);
    // Rounding to physical pixels can alter the ratio by a fraction of a dp.
    if (std::abs(height - width * bounds[index].height / bounds[index].width) > 0.6f) std::exit(2);
    for (auto node : value.absolute) {
      positive(node, scope, index);
      if (std::abs(YGNodeLayoutGetWidth(node) - width) > 0.6f ||
          std::abs(YGNodeLayoutGetHeight(node) - height) > 0.6f) std::exit(3);
    }
    if (width > YGNodeLayoutGetWidth(list) + 0.6f) std::exit(4);
    if (index > 0) {
      auto previous = tiles[index - 1].pressable;
      const float left = YGNodeLayoutGetLeft(value.pressable);
      const float top = YGNodeLayoutGetTop(value.pressable);
      const bool nextLine = top + 0.6f >= YGNodeLayoutGetTop(previous) + YGNodeLayoutGetHeight(previous);
      const bool sameLine = std::abs(top - YGNodeLayoutGetTop(previous)) < 0.6f &&
          left + 0.6f >= YGNodeLayoutGetLeft(previous) + YGNodeLayoutGetWidth(previous);
      if (!nextLine && !sameLine) {
        std::fprintf(stderr, "%s tile %zu overlaps its predecessor\n", scope, index);
        std::exit(5);
      }
    }
  }
  YGNodeFreeRecursive(root);
  YGConfigFree(config);
}

int main(int argc, char** argv) {
  control();
  const auto align = argc > 1 && std::strcmp(argv[1], "flex-start") == 0 ? YGAlignFlexStart : YGAlignStretch;
  const std::vector<Bounds> sizes{{240, 160}, {240, 135}, {100, 200}, {200, 200}, {100, 50}, {240, 60}};
  int cases = 0;
  for (const auto* scope : {"channel", "dm-received", "dm-own"})
    for (float width : {320.f, 390.f, 430.f})
      for (auto size : sizes) {
        verify(scope, width, {size}, align);
        verify(scope, width, {size, {240, 160}, {100, 200}}, align);
        cases += 2;
      }
  std::printf("Verified %d native layout cases: single/multiple, landscape/portrait/square, channels/DMs.\n", cases);
}
