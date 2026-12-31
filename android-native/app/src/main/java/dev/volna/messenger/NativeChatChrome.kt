@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)
package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Outline
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.constrainWidth
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun nativeRoomSubtitle(chat: VolnaChat, presence: String): String {
    if (chat.saved) return ""
    if (chat.parentId != 0L && chat.parentName.isNotBlank()) return chat.parentName
    if (chat.isBot) return "бот"
    val channel = chat.kind == "channel"
    if (!channel && chat.kind != "group") return presence
    val count = chat.memberCount
    val unit = when {
        count % 100 in 11..14 -> if (channel) "подписчиков" else "участников"
        count % 10 == 1 -> if (channel) "подписчик" else "участник"
        count % 10 in 2..4 -> if (channel) "подписчика" else "участника"
        else -> if (channel) "подписчиков" else "участников"
    }
    return "$count $unit"
}

@Composable
internal fun NativeChatIdentity(chat: VolnaChat, token: String, modifier: Modifier, enabled: Boolean, onProfile: () -> Unit) {
    val ink = NativeBarContent
    Row(modifier.clickable(enabled = enabled && !chat.saved, role = Role.Button, onClick = onProfile)
        .heightIn(min = 56.dp).padding(start = 4.dp, end = 6.dp, top = 5.dp, bottom = 5.dp),
        verticalAlignment = Alignment.CenterVertically) {
        when {
            chat.saved -> Box(Modifier.size(42.dp).clip(CircleShape).background(ink.copy(alpha = .2f)), contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.BookmarkBorder, null, tint = ink, modifier = Modifier.size(26.dp))
            }
            chat.parentId != 0L -> Box(Modifier.size(42.dp).clip(CircleShape).background(ink.copy(alpha = .16f)), contentAlignment = Alignment.Center) {
                NativeText(chat.topicIcon.ifBlank { "#" }, color = ink, fontSize = 23.sp, maxLines = 1)
            }
            else -> Avatar(chat.name, if (chat.peerId != 0L) chat.peerId else chat.id, chat.avatarUrl, token, size = 42.dp)
        }
        Column(Modifier.weight(1f).padding(start = 11.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                NativeText(if (chat.parentId != 0L) chat.topicTitle.ifBlank { chat.name } else chat.name,
                    modifier = Modifier.weight(1f, fill = false), color = ink, fontSize = 18.sp, lineHeight = 22.sp,
                    fontWeight = FontWeight.SemiBold, letterSpacing = 0.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (chat.muted) Icon(Icons.Outlined.NotificationsOff, "Уведомления отключены",
                    Modifier.padding(start = 5.dp).size(15.dp), tint = ink.copy(alpha = .76f))
            }
            val subtitle = nativeRoomSubtitle(chat, nativePresenceLabel(chat.peerOnline, chat.peerLastSeen))
            if (subtitle.isNotBlank()) NativeText(subtitle, color = ink.copy(alpha = if (chat.peerOnline) .97f else .83f),
                fontSize = 13.sp, lineHeight = 17.sp, letterSpacing = 0.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
internal fun NativeRoomDate(value: String, openCalendar: () -> Unit) {
    Box(Modifier.fillMaxWidth().padding(vertical = 7.dp), contentAlignment = Alignment.Center) {
        NativeText(value, Modifier.clip(CircleShape).background(Color.Black.copy(alpha = .39f))
            .clickable(onClickLabel = "Перейти к дате", onClick = openCalendar)
            .padding(horizontal = 12.dp, vertical = 4.dp), fontSize = 13.sp, lineHeight = 17.sp,
            fontWeight = FontWeight.Medium, color = Color.White)
    }
}

@Composable
internal fun NativeJumpButton(count: Int, modifier: Modifier, jump: () -> Unit) {
    Box(modifier) {
        Surface(onClick = jump, modifier = Modifier.size(48.dp), shape = CircleShape, shadowElevation = 2.dp, color = Panel) {
            Box(contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.KeyboardArrowDown, "К новым сообщениям", tint = Muted, modifier = Modifier.size(30.dp))
            }
        }
        if (count > 0) NativeText(if (count > 99) "99+" else count.toString(),
            Modifier.align(Alignment.TopCenter).offset(y = (-10).dp).clip(CircleShape).background(Accent)
                .defaultMinSize(minWidth = 21.dp).padding(horizontal = 5.dp, vertical = 2.dp),
            color = AccentText, textAlign = TextAlign.Center, fontSize = 12.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium)
    }
}

private data class AttachmentAction(val key: String, val label: String, val icon: ImageVector, val color: Color)

@Composable
internal fun NativeRoomAttachmentSheet(onDismiss: () -> Unit, onPick: (String) -> Unit) {
    val actions = remember {
        listOf(
            AttachmentAction("gallery", "Галерея", Icons.Outlined.PhotoLibrary, Color(0xFF418FE5)),
            AttachmentAction("camera", "Камера", Icons.Outlined.PhotoCamera, Color(0xFFE65960)),
            AttachmentAction("file", "Файл", Icons.Outlined.Description, Color(0xFF6959DE)),
            AttachmentAction("location", "Геопозиция", Icons.Outlined.LocationOn, Color(0xFF38A864)),
            AttachmentAction("contact", "Контакт", Icons.Outlined.PersonOutline, Color(0xFF2D9CB8)),
            AttachmentAction("music", "Музыка", Icons.Outlined.MusicNote, Color(0xFFDD568C)),
            AttachmentAction("poll", "Опрос", Icons.Outlined.Poll, Color(0xFFF19634)),
            AttachmentAction("checklist", "Чек-лист", Icons.Outlined.Checklist, Color(0xFF458CB9)),
            AttachmentAction("schedule", "Отложить", Icons.Outlined.Schedule, Color(0xFF8565DB))
        )
    }
    ModalBottomSheet(onDismissRequest = onDismiss, containerColor = Panel,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)) {
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val columns = (maxWidth / (90.dp * LocalDensity.current.fontScale.coerceAtLeast(1f))).toInt().coerceIn(2, 5)
            // Nine choices fit an even 3 × 3 grid on portrait phones.
            val count = if (columns == 4) 3 else columns
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 8.dp)) {
                actions.chunked(count).forEach { group ->
                    Row(Modifier.fillMaxWidth()) {
                        group.forEach { action ->
                            Column(Modifier.weight(1f).clip(RoundedCornerShape(14.dp)).clickable(role = Role.Button) {
                                onPick(action.key)
                            }.padding(vertical = 10.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                val brush = remember(action.color) { Brush.verticalGradient(listOf(
                                    lerp(action.color, Color.White, .2f), action.color)) }
                                Box(Modifier.size(54.dp).clip(CircleShape).background(brush), contentAlignment = Alignment.Center) {
                                    Icon(action.icon, null, tint = Color.White, modifier = Modifier.size(28.dp))
                                }
                                NativeText(action.label, Modifier.padding(top = 5.dp), color = TextMain,
                                    fontSize = 13.sp, lineHeight = 17.sp, letterSpacing = 0.sp, textAlign = TextAlign.Center)
                            }
                        }
                        if (group.size < count) Spacer(Modifier.weight((count - group.size).toFloat()))
                    }
                }
                HorizontalDivider(color = Muted.copy(alpha = .14f))
                TextButton(onClick = { onPick("format") }, modifier = Modifier.fillMaxWidth()) {
                    Icon(Icons.Outlined.TextFormat, null)
                    Spacer(Modifier.width(8.dp))
                    NativeText("Форматирование текста")
                }
                Spacer(Modifier.height(8.dp))
            }
        }
    }
}

/** Draw the tail in the same outline as the bubble, so gradients and press feedback stay continuous. */
internal data class NativeChatBubbleShape(
    val radius: Dp, val outgoing: Boolean, val joinedAbove: Boolean, val joinedBelow: Boolean
) : Shape {
    val tailSpace: Dp get() = if (joinedBelow || radius < 5.dp) 0.dp else 6.dp

    override fun createOutline(size: Size, layoutDirection: LayoutDirection, density: Density): Outline = with(density) {
        val right = outgoing == (layoutDirection == LayoutDirection.Ltr)
        fun x(value: Float) = if (right) value else size.width - value
        val h = size.height
        val tail = tailSpace.toPx().coerceAtMost(size.width * .15f)
        val w = size.width - tail
        val r = minOf(radius.toPx(), w / 2f, h / 2f)
        val top = if (joinedAbove) minOf(5.dp.toPx(), r) else r
        val bottom = minOf(5.dp.toPx(), r, (w - r) / 2f)
        val path = Path().apply {
            moveTo(x(r), 0f)
            lineTo(x(w - top), 0f)
            quadraticBezierTo(x(w), 0f, x(w), top)
            if (tail > 0) {
                val rise = minOf(12.dp.toPx(), h / 2f)
                lineTo(x(w), h - rise)
                cubicTo(x(w), h - rise * .42f, x(w + tail * .55f), h - rise * .2f, x(size.width), h)
                quadraticBezierTo(x(w), h, x(w - bottom), h - bottom * .36f)
                quadraticBezierTo(x(w - bottom * 1.4f), h, x(w - 2f * bottom), h)
            } else {
                lineTo(x(w), h - bottom)
                quadraticBezierTo(x(w), h, x(w - bottom), h)
            }
            lineTo(x(r), h)
            quadraticBezierTo(x(0f), h, x(0f), h - r)
            lineTo(x(0f), r)
            quadraticBezierTo(x(0f), 0f, x(r), 0f)
            close()
        }
        Outline.Generic(path)
    }
}

// Text reports its last line during measurement. Keep that result for remeasures
// where only the delivery status changes, without another state/recomposition pass.
private class ChatTextMetrics {
    var layout: TextLayoutResult? = null
}

@Composable
internal fun NativeChatTextLine(
    content: @Composable ((TextLayoutResult) -> Unit) -> Unit,
    stamp: @Composable () -> Unit
) {
    val metrics = remember { ChatTextMetrics() }
    Layout(content = {
        Box { content { metrics.layout = it } }
        Box { stamp() }
    }) { nodes, constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val body = nodes[0].measure(loose)
        val meta = nodes[1].measure(loose)
        val gap = if (meta.width > 0) 7.dp.roundToPx() else 0
        val rowWidth = body.width + gap + meta.width
        val natural = rowWidth <= loose.maxWidth
        val width = constraints.constrainWidth(if (natural) rowWidth else maxOf(body.width, meta.width))
        val fitsLastLine = !natural && metrics.layout?.let { text ->
            val last = text.lineCount - 1
            if (last < 0 || text.size.width != body.width) false
            else {
                val space = if (layoutDirection == LayoutDirection.Ltr) width - text.getLineRight(last)
                    else width - body.width + text.getLineLeft(last)
                space >= gap + meta.width && body.height - text.getLineTop(last) >= meta.height
            }
        } == true
        val height = constraints.constrainHeight(if (natural || fitsLastLine) maxOf(body.height, meta.height)
            else body.height + meta.height)
        layout(width, height) {
            body.placeRelative(0, 0)
            meta.placeRelative(width - meta.width, height - meta.height)
        }
    }
}
