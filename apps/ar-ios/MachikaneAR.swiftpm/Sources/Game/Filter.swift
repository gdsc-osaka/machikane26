import Foundation

/// The visual filter state selected by physical marker detection.
public enum MarkerFilter: String, CaseIterable, Identifiable {
    case none = "NONE"
    case blue = "BLUE"
    case red = "RED"
    case purple = "PURPLE (BLUE + RED)"
    case yellow = "YELLOW"

    public var id: String { rawValue }
}

/// The kind of prompt presented when a filter marker is recognized.
public enum FilterPromptKind: Equatable {
    case apply
    case replace
}
