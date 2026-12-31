package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.People as FilledPeople
import androidx.compose.material.icons.filled.Call as FilledCall
import androidx.compose.material.icons.filled.Settings as FilledSettings
import androidx.compose.material.icons.outlined.People
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.selection.selectable
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal fun nativeHomeTabIndex(tab: String,thirdTab: String) = when(tab){"chats"->0;"contacts"->1;thirdTab->2;"account"->3;else->2}

@Composable
internal fun NativeHomeNavigation(selected: String, user: VolnaUser?, token: String, unread: Int,
    onSelect: (String) -> Unit, onProfile: () -> Unit, modifier: Modifier = Modifier) {
    val style = LocalNativeAppearance.current.navigationStyle
    val palette = nativePillColors(style)
    val surface = if (style.surface == 0L) Panel else palette.surface
    val indicator = if (style.selected == 0L) lerp(surface, Accent, .15f) else palette.selected
    val shape = RoundedCornerShape(style.radius.dp)
    val motion = LocalMotionEnabled.current
    val tabs = listOf(
        Triple("chats", "Чаты", if (selected == "chats") Icons.Filled.ChatBubble else Icons.Outlined.ChatBubbleOutline),
        Triple("contacts", "Контакты", if (selected == "contacts") Icons.Filled.FilledPeople else Icons.Outlined.People),
        if (style.thirdTab == "calls") Triple("calls", "Звонки", if (selected == "calls") Icons.Filled.FilledCall else Icons.Outlined.Call)
        else Triple("profile", "Настройки", if (selected == "profile") Icons.Filled.FilledSettings else Icons.Outlined.Settings),
        Triple("account", "Профиль", Icons.Outlined.PersonOutline)
    )
    val current = if (selected == "profile" && style.thirdTab == "calls") "account" else selected
    val index = tabs.indexOfFirst { it.first == current }
    BoxWithConstraints(modifier.shadow(6.dp, shape).clip(shape).background(surface)
        .border(1.dp, TextMain.copy(alpha = .09f), shape).padding(3.dp)) {
        var measuredHeight by remember { mutableStateOf(style.height.dp) }
        val density = LocalDensity.current
        val slot = maxWidth / tabs.size
        val offset by animateDpAsState(slot * index.coerceAtLeast(0),
            animationSpec = tween(if (motion) 220 else 0), label = "navigation-highlight")
        if (index >= 0) Box(Modifier.offset(x = offset).width(slot).height(measuredHeight).background(indicator, shape))
        Row(Modifier.fillMaxWidth().selectableGroup().onSizeChanged { measuredHeight = with(density) { it.height.toDp() } }
            .heightIn(min = style.height.dp), verticalAlignment = Alignment.CenterVertically) {
            tabs.forEach { (key, label, icon) ->
                val active = key == current
                val tint = if (active) palette.selectedText else palette.text
                Column(
                    Modifier.weight(1f).heightIn(min = style.height.dp).clip(shape)
                        .semantics { contentDescription = label }
                        .selectable(selected = active, role = Role.Tab,
                            onClick = { if (key == "account") onProfile() else onSelect(key) }).padding(vertical = 5.dp),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center
                ) {
                    if (style.icons) NativeNavigationIconBadge(if (key == "chats" && style.badges) unread else 0) {
                        if (key == "account") {
                            val ring = if (active) Modifier.border(1.5.dp, tint, CircleShape) else Modifier
                            Box(ring.padding(2.dp)) {
                                Avatar(user?.name ?: "В", user?.id ?: 0, user?.avatarUrl, token, size = style.iconSize.dp)
                            }
                        } else Icon(icon, null, tint = tint, modifier = Modifier.size(style.iconSize.dp))
                    }
                    if (style.labels) Row(verticalAlignment = Alignment.CenterVertically) {
                        NativeText(label, color = tint, fontSize = style.textSize.sp, lineHeight = (style.textSize + 3).sp,
                            fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium, letterSpacing = 0.sp,
                            modifier = Modifier.weight(1f, fill = false).padding(top = if (style.icons) 2.dp else 0.dp),
                            maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                        if (!style.icons && style.badges && key == "chats") NativeUnreadBadge(unread, Modifier.padding(start = 3.dp), fontSize = 10.sp)
                    }
                }
            }
        }
    }
}
