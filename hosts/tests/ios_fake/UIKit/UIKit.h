/* Stub UIKit/Foundation/CoreGraphics declarations for the
 * sandbox syntax/type harness (run_ios_fake.sh).
 *
 * This is NOT the iOS SDK: it declares just enough of the
 * real API surface, with real signatures, for clang to
 * syntax- and type-check hosts/ios_uikit.m and the iOS seam
 * in hosts/host_demo.c on Linux. It proves the code is
 * well-formed Objective-C against the shapes it uses; it
 * proves nothing about linking, signing, or running on a
 * device/simulator. Real proof needs Xcode on a Mac
 * (hosts/ci/hosts.yml.draft) plus a device run.
 */
#ifndef TOKUI_FAKE_UIKIT_H
#define TOKUI_FAKE_UIKIT_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

typedef bool BOOL;
#define YES true
#define NO false
typedef unsigned long NSUInteger;
typedef long NSInteger;
enum { NSNotFound = 9223372036854775807L };
typedef uint16_t unichar;
typedef double CGFloat;
typedef struct objc_class *Class;
typedef struct objc_selector *SEL;
typedef struct objc_object *id;
#define nil ((id)0)

typedef struct { CGFloat x, y; } CGPoint;
typedef struct { CGFloat width, height; } CGSize;
typedef struct { CGPoint origin; CGSize size; } CGRect;
typedef struct {
  CGFloat top, left, bottom, right;
} UIEdgeInsets;
extern const CGRect CGRectZero;
extern const UIEdgeInsets UIEdgeInsetsZero;
/* CGRectMake: platform test double for CGRectMake. */
static inline CGRect CGRectMake(CGFloat x, CGFloat y,
                                CGFloat w, CGFloat h) {
  CGRect r = {{x, y}, {w, h}};
  return r;
}

/* CoreGraphics (the slice ios_uikit.m uses). */
typedef struct CGContext *CGContextRef;
typedef struct CGColorSpace *CGColorSpaceRef;
typedef struct CGDataProvider *CGDataProviderRef;
typedef struct CGImage *CGImageRef;
typedef uint32_t CGBitmapInfo;
enum {
  kCGImageAlphaNoneSkipLast = 5,
  kCGBitmapByteOrder32Big = 4 << 12
};
typedef enum {
  kCGRenderingIntentDefault = 0
} CGColorRenderingIntent;
typedef void (*CGDataProviderReleaseDataCallback)(
    void *info, const void *data, size_t size);
/* CGColorSpaceCreateDeviceRGB: platform test double for
 * CGColorSpaceCreateDeviceRGB. */
CGColorSpaceRef CGColorSpaceCreateDeviceRGB(void);
/* CGDataProviderCreateWithData: platform test double for
 * CGDataProviderCreateWithData. */
CGDataProviderRef CGDataProviderCreateWithData(
    void *info, const void *data, size_t size,
    CGDataProviderReleaseDataCallback release_callback);
/* CGImageCreate: platform test double for CGImageCreate. */
CGImageRef CGImageCreate(size_t width, size_t height,
                         size_t bits_per_component,
                         size_t bits_per_pixel,
                         size_t bytes_per_row,
                         CGColorSpaceRef space,
                         CGBitmapInfo bitmap_info,
                         CGDataProviderRef provider,
                         const CGFloat *decode, bool interpolate,
                         CGColorRenderingIntent intent);
/* CGContextSaveGState: platform test double for CGContextSaveGState. */
void CGContextSaveGState(CGContextRef ctx);
/* CGContextRestoreGState: platform test double for
 * CGContextRestoreGState. */
void CGContextRestoreGState(CGContextRef ctx);
/* CGContextTranslateCTM: platform test double for
 * CGContextTranslateCTM. */
void CGContextTranslateCTM(CGContextRef ctx, CGFloat tx, CGFloat ty);
/* CGContextScaleCTM: platform test double for CGContextScaleCTM. */
void CGContextScaleCTM(CGContextRef ctx, CGFloat sx, CGFloat sy);
/* CGContextDrawImage: platform test double for CGContextDrawImage. */
void CGContextDrawImage(CGContextRef ctx, CGRect rect,
                        CGImageRef image);
/* CGImageRelease: platform test double for CGImageRelease. */
void CGImageRelease(CGImageRef image);
/* CGDataProviderRelease: platform test double for
 * CGDataProviderRelease. */
void CGDataProviderRelease(CGDataProviderRef provider);
/* CGColorSpaceRelease: platform test double for CGColorSpaceRelease. */
void CGColorSpaceRelease(CGColorSpaceRef space);
/* CFAbsoluteTimeGetCurrent: platform test double for
 * CFAbsoluteTimeGetCurrent. */
double CFAbsoluteTimeGetCurrent(void);

@class NSString, NSArray, NSDictionary, NSSet, NSNotification;
@class NSMutableArray, NSURL, UTType;
@class UIDocumentPickerViewController;
@class UIView, UIWindow, UIViewController, UIApplication;
@class UIScreen;
@class UITouch, UIPress, UIKey, UIEvent, UIPressesEvent;
@class UITraitCollection;

@protocol NSObject
@end

/* NSLog: platform test double for NSLog. */
void NSLog(NSString *format, ...);
/* NSStringFromClass: platform test double for NSStringFromClass. */
NSString *NSStringFromClass(Class cls);

@interface NSObject
+ (instancetype)alloc;
- (instancetype)init;
- (void)dealloc;
+ (Class)class;
@end

typedef NSUInteger NSStringEncoding;
enum { NSUTF8StringEncoding = 4 };

@interface NSString : NSObject
+ (instancetype)stringWithUTF8String:(const char *)bytes;
- (instancetype)initWithBytes:(const void *)bytes
                       length:(NSUInteger)len
                     encoding:(NSStringEncoding)encoding;
- (const char *)UTF8String;
- (NSUInteger)length;
- (unichar)characterAtIndex:(NSUInteger)index;
@end

@interface NSArray : NSObject
- (NSUInteger)count;
- (id)objectAtIndex:(NSUInteger)index;
- (NSUInteger)indexOfObject:(id)object;
@end

@interface NSMutableArray : NSArray
+ (instancetype)array;
- (void)addObject:(id)object;
- (void)removeAllObjects;
@end

@interface NSURL : NSObject
@property (nonatomic, readonly) NSString *path;
- (BOOL)startAccessingSecurityScopedResource;
- (void)stopAccessingSecurityScopedResource;
@end

/* UniformTypeIdentifiers slice (iOS 14+). */
@interface UTType : NSObject
+ (UTType *)typeWithFilenameExtension:(NSString *)ext;
@end
extern UTType *const UTTypeData;

@protocol UIDocumentPickerDelegate <NSObject>
@optional
- (void)documentPicker:
    (UIDocumentPickerViewController *)controller
    didPickDocumentsAtURLs:(NSArray *)urls;
- (void)documentPickerWasCancelled:
    (UIDocumentPickerViewController *)controller;
@end

@interface NSDictionary : NSObject
- (id)objectForKey:(id)key;
@end

@interface NSSet : NSObject
- (NSArray *)allObjects;
@end

@interface NSValue : NSObject
- (CGRect)CGRectValue;
@end

@interface NSNotification : NSObject
@property (nonatomic, readonly) NSString *name;
@property (nonatomic, readonly) NSDictionary *userInfo;
@end

@interface NSNotificationCenter : NSObject
+ (NSNotificationCenter *)defaultCenter;
- (void)addObserver:(id)observer selector:(SEL)selector
               name:(NSString *)name object:(id)object;
- (void)removeObserver:(id)observer;
@end

extern NSString *const UIKeyboardWillChangeFrameNotification;
extern NSString *const UIKeyboardWillHideNotification;
extern NSString *const UIKeyboardFrameEndUserInfoKey;

typedef enum {
  UIViewContentModeScaleToFill = 0,
  UIViewContentModeRedraw = 3
} UIViewContentMode;

typedef enum {
  UITouchTypeDirect = 0,
  UITouchTypeIndirect = 1,
  UITouchTypePencil = 2,
  UITouchTypeIndirectPointer = 3
} UITouchType;

typedef enum { UIKeyboardTypeDefault = 0 } UIKeyboardType;
typedef enum {
  UITextAutocorrectionTypeDefault = 0,
  UITextAutocorrectionTypeNo = 1
} UITextAutocorrectionType;
typedef enum {
  UITextAutocapitalizationTypeNone = 0
} UITextAutocapitalizationType;
typedef enum {
  UITextSpellCheckingTypeDefault = 0,
  UITextSpellCheckingTypeNo = 1
} UITextSpellCheckingType;
typedef enum {
  UITextSmartQuotesTypeDefault = 0,
  UITextSmartQuotesTypeNo = 1
} UITextSmartQuotesType;
typedef enum {
  UITextSmartDashesTypeDefault = 0,
  UITextSmartDashesTypeNo = 1
} UITextSmartDashesType;
typedef enum { UIReturnKeyDefault = 0 } UIReturnKeyType;

@protocol UITextInputTraits <NSObject>
@optional
@property (nonatomic) UIKeyboardType keyboardType;
@property (nonatomic) UITextAutocorrectionType autocorrectionType;
@property (nonatomic)
    UITextAutocapitalizationType autocapitalizationType;
@property (nonatomic) UITextSpellCheckingType spellCheckingType;
@property (nonatomic) UITextSmartQuotesType smartQuotesType;
@property (nonatomic) UITextSmartDashesType smartDashesType;
@property (nonatomic) UIReturnKeyType returnKeyType;
@end

@protocol UIKeyInput <UITextInputTraits>
- (BOOL)hasText;
- (void)insertText:(NSString *)text;
- (void)deleteBackward;
@end

@interface UIResponder : NSObject
- (BOOL)canBecomeFirstResponder;
- (BOOL)becomeFirstResponder;
- (BOOL)isFirstResponder;
@property (nonatomic, readonly) UIView *inputView;
- (void)reloadInputViews;
- (void)touchesBegan:(NSSet *)touches withEvent:(UIEvent *)event;
- (void)touchesMoved:(NSSet *)touches withEvent:(UIEvent *)event;
- (void)touchesEnded:(NSSet *)touches withEvent:(UIEvent *)event;
- (void)touchesCancelled:(NSSet *)touches
               withEvent:(UIEvent *)event;
- (void)pressesBegan:(NSSet *)presses
           withEvent:(UIPressesEvent *)event;
- (void)pressesEnded:(NSSet *)presses
           withEvent:(UIPressesEvent *)event;
- (void)pressesCancelled:(NSSet *)presses
               withEvent:(UIPressesEvent *)event;
@end

@class UIColor;
@interface UIColor : NSObject
+ (UIColor *)blackColor;
@end

@interface UITraitCollection : NSObject
@property (nonatomic, readonly) CGFloat displayScale;
@end

@interface UIView : UIResponder
- (instancetype)initWithFrame:(CGRect)frame;
@property (nonatomic) CGRect frame;
@property (nonatomic, readonly) CGRect bounds;
@property (nonatomic) BOOL opaque;
@property (nonatomic, strong) UIColor *backgroundColor;
@property (nonatomic) UIViewContentMode contentMode;
@property (nonatomic) BOOL multipleTouchEnabled;
@property (nonatomic) CGFloat contentScaleFactor;
@property (nonatomic, readonly) UIEdgeInsets safeAreaInsets;
@property (nonatomic, readonly) UITraitCollection *traitCollection;
@property (nonatomic, readonly) UIWindow *window;
- (void)setNeedsDisplay;
- (void)drawRect:(CGRect)rect;
- (void)layoutSubviews;
- (void)safeAreaInsetsDidChange;
- (void)traitCollectionDidChange:(UITraitCollection *)previous;
@end

@interface UIWindow : UIView
@property (nonatomic, strong) UIViewController *rootViewController;
@property (nonatomic, readonly) UIScreen *screen;
- (void)makeKeyAndOrderFront:(id)sender;
@end

@interface UIViewController : UIResponder
@property (nonatomic, strong) UIView *view;
@property (nonatomic, strong) NSString *title;
- (void)loadView;
- (void)viewDidLoad;
- (BOOL)prefersStatusBarHidden;
- (BOOL)prefersHomeIndicatorAutoHidden;
- (void)setNeedsStatusBarAppearanceUpdate;
- (void)presentViewController:(UIViewController *)vc
                     animated:(BOOL)animated
                   completion:(id)completion; /* block in the SDK */
@end

@interface UIDocumentPickerViewController
    : UIViewController
- (instancetype)initForOpeningContentTypes:(NSArray *)types;
@property (nonatomic, assign)
    id<UIDocumentPickerDelegate> delegate;
@property (nonatomic) BOOL allowsMultipleSelection;
@end

@interface UIScreen : NSObject
+ (UIScreen *)mainScreen;
+ (NSArray *)screens;
@property (nonatomic, readonly) CGRect bounds;
@property (nonatomic, readonly) CGFloat nativeScale;
@property (nonatomic, readonly) CGFloat scale;
@end

@interface UIPasteboard : NSObject
+ (UIPasteboard *)generalPasteboard;
@property (nonatomic, strong) NSString *string;
@end

@interface UIEvent : NSObject
@end

@interface UIPressesEvent : UIEvent
@end

@interface UITouch : NSObject
@property (nonatomic, readonly) UITouchType type;
- (CGPoint)locationInView:(UIView *)view;
@end

@interface UIKey : NSObject
@property (nonatomic, readonly) NSInteger keyCode;
@property (nonatomic, readonly) NSInteger modifierFlags;
@property (nonatomic, readonly) NSString *characters;
@property (nonatomic, readonly)
    NSString *charactersIgnoringModifiers;
@end

@interface UIPress : NSObject
@property (nonatomic, readonly) UIKey *key;
@end

@protocol UIApplicationDelegate <NSObject>
@optional
- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)options;
- (void)applicationDidBecomeActive:(UIApplication *)application;
- (void)applicationWillResignActive:(UIApplication *)application;
- (void)applicationWillTerminate:(UIApplication *)application;
@end

@interface UIApplication : UIResponder
+ (UIApplication *)sharedApplication;
@end

/* UIApplicationMain: returns the UIApplicationMain. */
int UIApplicationMain(int argc, char *argv[],
                      NSString *principal_class_name,
                      NSString *delegate_class_name);
/* UIGraphicsGetCurrentContext: returns the
 * UIGraphicsGetCurrentContext. */
CGContextRef UIGraphicsGetCurrentContext(void);

#endif
