import Foundation

/// The visual filter state selected by physical marker detection.
public enum MarkerFilter: String, CaseIterable, Identifiable {
    case none = "NONE"
    case red = "RED"
    case blue = "BLUE"
    case green = "GREEN"
    case yellow = "YELLOW"
    case purple = "PURPLE (BLUE + RED)"

    public var id: String { rawValue }
}

/// The kind of prompt presented when a filter marker is recognized.
public enum FilterPromptKind: Equatable {
    case apply
    case replace
}
