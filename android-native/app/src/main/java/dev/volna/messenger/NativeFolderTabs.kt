package dev.volna.messenger

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.*
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.key
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal data class NativePillColors(val surface: Color, val selected: Color, val selectedText: Color, val text: Color)

@Composable
internal fun nativePillColors(style: NativeNavigationStyle = NativeNavigationStyle.Folders): NativePillColors {
    val dark = Ink.luminance() < .5f
    val surface = if (dark) lerp(Ink, TextMain, .065f) else Input
    return NativePillColors(if (style.surface == 0L) surface else Color(style.surface.toInt()),
        if (style.selected != 0L) Color(style.selected.toInt()) else if (dark) lerp(surface, Accent, .20f) else Panel,
        if (style.selectedText != 0L) Color(style.selectedText.toInt()) else if (dark) lerp(Accent, TextMain, .15f) else Accent,
        if (style.text != 0L) Color(style.text.toInt()) else if (dark) lerp(surface, TextMain, .72f) else Muted)
}

// Share the entire viewport equally while every tab still fits. Distribute the
// remainder too: dividing 361 px into three tabs must not leave a blank pixel.
// Otherwise every scrollable tab keeps the width required by the longest title,
// so the row never leaves unused space or mixes narrow and wide segments.
internal fun nativeFolderTabWidths(viewportWidth: Int, naturalWidths: List<Int>): List<Int> {
    if (naturalWidths.isEmpty()) return emptyList()
    val equalWidths = List(naturalWidths.size) { index ->
        viewportWidth / naturalWidths.size + if (index < viewportWidth % naturalWidths.size) 1 else 0
    }
    return if (naturalWidths.indices.all { naturalWidths[it] <= equalWidths[it] }) equalWidths
        else List(naturalWidths.size) { naturalWidths.max() }
}

@Composable
internal fun NativeFolderTabs(
    folders: List<NativeFolder>, chats: List<VolnaChat>, selected: String, pagePosition: (() -> Float)? = null, onSelect: (String) -> Unit
) {
    val tabs = nativeNavigationFolders(folders, chats)
    if (tabs.isEmpty()) return
    val scroll = rememberScrollState()
    val density = LocalDensity.current
    val style = LocalNativeAppearance.current.foldersStyle
    // The standard tabs continue the top bar. Explicit shape or colour
    // customisations still use the editable segmented control.
    val underline = style.radius == NativeNavigationStyle.Folders.radius &&
        style.surface == 0L && style.selected == 0L && style.text == 0L && style.selectedText == 0L
    val colors = if (underline) NativePillColors(NativeBarColor, NativeBarContent, NativeBarContent,
        NativeBarContent.copy(alpha = .80f)) else nativePillColors(style)
    var widths by remember { mutableStateOf(emptyList<Int>()) }
    val motion = LocalMotionEnabled.current
    val surface = if (underline) Modifier.fillMaxWidth().background(colors.surface).padding(horizontal = style.sideInset.dp)
        else Modifier.fillMaxWidth().padding(horizontal = style.sideInset.dp, vertical = 3.dp)
            .clip(RoundedCornerShape(style.radius.dp)).background(colors.surface).padding(3.dp)
    BoxWithConstraints(surface.clipToBounds()) {
        val viewportWidth = with(density) { maxWidth.roundToPx() }
        val selectedIndex = tabs.indexOfFirst { nativeFolderKey(it) == selected }
        LaunchedEffect(selectedIndex, widths, viewportWidth) {
            if (widths.size == tabs.size && selectedIndex in widths.indices) {
                val offset = (widths.take(selectedIndex).sum() + widths[selectedIndex] / 2 - viewportWidth / 2)
                    .coerceIn(0, (widths.sum() - viewportWidth).coerceAtLeast(0))
                if (motion) scroll.animateScrollTo(offset) else scroll.scrollTo(offset)
            }
        }
        Canvas(Modifier.matchParentSize()) {
            if (widths.isNotEmpty() && (pagePosition != null || selectedIndex >= 0)) {
                val position = (pagePosition?.invoke() ?: selectedIndex.toFloat()).coerceIn(0f, widths.lastIndex.toFloat())
                val index = position.toInt()
                val fraction = position - index
                val start = widths.take(index).sum() + widths[index] * fraction - scroll.value
                val width = widths[index] + ((widths.getOrNull(index + 1) ?: widths[index]) - widths[index]) * fraction
                val x = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - start - width else start
                if (underline) {
                    val line = minOf(width * .70f, 112.dp.toPx())
                    drawRoundRect(colors.selected, Offset(x + (width - line) / 2, size.height - 3.dp.toPx()),
                        Size(line, 6.dp.toPx()), CornerRadius(3.dp.toPx()))
                } else {
                    drawRoundRect(colors.selected, Offset(x, 0f), Size(width, size.height), CornerRadius(style.radius.dp.toPx()))
                }
            }
        }
        Layout(
            modifier = Modifier.fillMaxWidth().horizontalScroll(scroll),
            content = {
                tabs.forEach { folder -> key(folder.id) {
                    val folderKey = if (folder.rule == "all") "all" else "folder:${folder.id}"
                    val active = selected == folderKey || folder.rule == "all" && selected == "all"
                    val unread = chats.count { (it.unread > 0 || it.manualUnread) && (if (folder.rule == "all") nativeUnassignedChat(it, tabs) && nativeChatFilter(it, "all") else nativeFolderMatches(folder, it)) }
                    Row(
                        Modifier.heightIn(min = if (underline && style.height == NativeNavigationStyle.Folders.height) 48.dp else style.height.dp)
                            .widthIn(min = 48.dp).clip(RoundedCornerShape(if (underline) 4.dp else style.radius.dp))
                            .background(if (!underline && pagePosition == null && active) colors.selected else Color.Transparent)
                            .semantics { contentDescription = folder.name }.selectable(selected = active, role = Role.Tab, onClick = { onSelect(folderKey) })
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.Center
                    ) {
                        NativeText(
                            (if (style.icons) folder.icon else "") + (if (style.labels) folder.name else if (folder.icon.isBlank()) "▤" else ""),
                            modifier = Modifier.weight(1f, fill = false),
                            color = if (active) colors.selectedText else colors.text,
                            fontSize = style.textSize.sp, fontWeight = if (underline) FontWeight.SemiBold else FontWeight.Medium,
                            letterSpacing = 0.sp,
                            maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis
                        )
                        if (style.badges) NativeUnreadBadge(
                            unread, Modifier.padding(start = 5.dp),
                            containerColor = if (underline) {
                                if (active) colors.selectedText else colors.selectedText.copy(alpha = .24f)
                            } else if (active) Accent else Muted,
                            contentColor = if (underline) {
                                if (active) colors.surface else colors.selectedText
                            } else if (active) AccentText else Panel,
                            countDescription = "Непрочитанных чатов"
                        )
                    }
                } }
            }
        ) { measurables, constraints ->
            val naturalWidths = measurables.map {
                it.maxIntrinsicWidth(Constraints.Infinity).coerceAtMost(viewportWidth)
            }
            val measuredWidths = nativeFolderTabWidths(viewportWidth, naturalWidths)
            if(widths!=measuredWidths)widths=measuredWidths
            val tabs = measurables.mapIndexed { index, tab ->
                tab.measure(Constraints(minWidth = widths[index], maxWidth = widths[index], maxHeight = constraints.maxHeight))
            }
            layout(widths.sum(), tabs.maxOfOrNull { it.height } ?: 0) {
                var x = 0
                tabs.forEach { tab -> tab.placeRelative(x, 0); x += tab.width }
            }
        }
    }
}

@Composable
internal fun NativeUnreadBadge(
    count: Int, modifier: Modifier = Modifier, containerColor: Color = Accent,
    contentColor: Color = AccentText, manualUnread: Boolean = false,
    countDescription: String = "Непрочитанных сообщений", fontSize: TextUnit = 11.sp
) {
    if (count <= 0 && !manualUnread) return
    val label = if (count > 99) "99+" else if (count > 0) count.toString() else "•"
    val diameter = when (label.length) { 1 -> 20.dp; 2 -> 24.dp; else -> 30.dp } *
        (LocalDensity.current.fontScale * fontSize.value / 11f).coerceAtLeast(1f)
    Box(
        modifier.sizeIn(maxWidth = diameter, maxHeight = diameter).aspectRatio(1f).size(diameter)
            .clip(CircleShape).background(containerColor).clearAndSetSemantics {
            contentDescription = if (count > 0) "$countDescription: $count" else "Помечено как непрочитанное"
        },
        contentAlignment = Alignment.Center
    ) {
        NativeText(label, color = contentColor, fontSize = fontSize, lineHeight = fontSize * 1.15f,
            fontWeight = FontWeight.SemiBold,
            maxLines = 1, softWrap = false)
    }
}

// Material BadgedBox reports only the icon's height and places the badge above
// it. Reserve the whole circle here so the navigation pill cannot clip it or
// draw its label through the bottom of a large unread counter.
@Composable
internal fun NativeNavigationIconBadge(count: Int, content: @Composable () -> Unit) {
    Layout(content = {
        Box(contentAlignment = Alignment.Center) { content() }
        Box { NativeUnreadBadge(count, containerColor = Color(0xFFE44855), contentColor = Color.White, fontSize = 10.sp, countDescription = "Непрочитанных чатов") }
    }) { measurables, constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val icon = measurables[0].measure(loose)
        val badge = measurables[1].measure(loose)
        val iconTop = (badge.height / 2 - 7.dp.roundToPx()).coerceAtLeast(0)
        val side = (badge.width - 4.dp.roundToPx()).coerceAtLeast(0)
        val width = constraints.constrainWidth(icon.width + 2 * side)
        val height = constraints.constrainHeight(maxOf(icon.height + iconTop, badge.height))
        layout(width, height) {
            // Symmetric reserved space keeps the icon centred over its label.
            icon.placeRelative((width - icon.width) / 2, height - icon.height)
            badge.placeRelative(width - badge.width, 0)
        }
    }
}
